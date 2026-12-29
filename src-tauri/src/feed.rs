use reqwest::{Client, Url};
use std::io::Read;
use std::{net::IpAddr, time::Duration};

fn public_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let [a, b, ..] = ip.octets();
            !ip.is_private()
                && !ip.is_loopback()
                && !ip.is_link_local()
                && !ip.is_documentation()
                && a != 0
                && a < 224
                && !matches!((a, b), (100, 64..=127) | (192, 0) | (198, 18..=19))
        }
        IpAddr::V6(ip) => {
            let [a, b, ..] = ip.segments();
            (0x2000..0x4000).contains(&a)
                && a != 0x2002
                && !(a == 0x2001 && (b < 0x200 || b == 0xdb8))
        }
    }
}

#[tauri::command]
pub fn notify_reset(window: tauri::Window, message: Option<String>) -> Result<(), &'static str> {
    use tauri_plugin_notification::{NotificationExt, PermissionState};
    if window.label() != "main" {
        return Err("blocked");
    }
    let notifications = window.notification();
    if let Some(message) = message {
        notifications
            .builder()
            .title("Codex · codex-reset.com")
            .body(message.chars().take(200).collect::<String>())
            .show()
            .map_err(|_| "notification")
    } else if matches!(
        notifications.request_permission(),
        Ok(PermissionState::Granted)
    ) {
        Ok(())
    } else {
        Err("permission")
    }
}

#[tauri::command]
pub async fn read_feed(window: tauri::Window, url: String) -> Result<String, String> {
    if window.label() != "main" {
        return Err("blocked".into());
    }
    tokio::time::timeout(Duration::from_secs(15), download(&url))
        .await
        .map_err(|_| "network")?
}

async fn download(input: &str) -> Result<String, String> {
    let catalog = input == "https://models.dev/api.json";
    let limit = if catalog { 16 } else { 4 } * 1024 * 1024;
    let url = Url::parse(input).map_err(|_| "blocked")?;
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("blocked".into());
    }
    let host = url.domain().ok_or("blocked")?;
    // Pin this request to validated addresses. Redirects must not bypass the same restriction.
    let addresses: Vec<_> = tokio::net::lookup_host((host, 443))
        .await
        .map_err(|_| "network")?
        .filter(|addr| public_address(addr.ip()))
        .collect();
    if addresses.is_empty() {
        return Err("blocked".into());
    }
    let reset = host == "codex-reset.com";
    let client = Client::builder()
        .user_agent(if reset {
            concat!(
                "ALwith-Sharks/",
                env!("CARGO_PKG_VERSION"),
                " (+https://github.com/Ludidi/alwtih-sharks)"
            )
        } else {
            "DesktopFeedReader/1.0"
        })
        .no_proxy()
        .resolve_to_addrs(host, &addresses)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .build()
        .map_err(|_| "network")?;
    let mut response = client
        .get(url.clone())
        .header(
            "Accept",
            if (reset && url.path().starts_with("/api/"))
                || catalog
                || host == "api.github.com"
                || host == "static.alwith.ai"
            {
                "application/json"
            } else if matches!(
                host,
                "docs.volcengine.com"
                    | "help.aliyun.com"
                    | "developers.openai.com"
                    | "api-docs.deepseek.com"
            ) || url.path().ends_with(".md")
            {
                "text/markdown,text/html,*/*"
            } else {
                "application/rss+xml, application/atom+xml, application/xml, text/xml"
            },
        )
        .send()
        .await
        .map_err(|_| "network")?;
    if response.status().is_redirection() {
        return Err("redirect".into());
    }
    if reset && response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        let delay = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("300");
        return Err(format!("retry-after:{delay}"));
    }
    if !response.status().is_success() {
        return Err("network".into());
    }
    let gzip = response
        .headers()
        .get(reqwest::header::CONTENT_ENCODING)
        .is_some_and(|encoding| encoding.as_bytes().eq_ignore_ascii_case(b"gzip"));
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        if bytes.len() + chunk.len() > limit {
            return Err("large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    if gzip {
        return decode_gzip(&bytes, limit).map_err(str::to_owned);
    }
    String::from_utf8(bytes).map_err(|_| "format".to_owned())
}

fn decode_gzip(bytes: &[u8], limit: usize) -> Result<String, &'static str> {
    let mut decoded = Vec::new();
    flate2::read::MultiGzDecoder::new(bytes)
        .take(limit as u64 + 1)
        .read_to_end(&mut decoded)
        .map_err(|_| "format")?;
    if decoded.len() > limit {
        return Err("large");
    }
    String::from_utf8(decoded).map_err(|_| "format")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gzip_respects_decoded_limit() {
        use std::io::Write;
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        encoder.write_all(b"<rss/>").unwrap();
        let data = encoder.finish().unwrap();
        assert_eq!(decode_gzip(&data, 6).unwrap(), "<rss/>");
        assert_eq!(decode_gzip(&data, 5), Err("large"));
    }

    #[test]
    fn rejects_local_and_reserved_destinations() {
        for ip in [
            "127.0.0.1",
            "10.0.0.2",
            "169.254.169.254",
            "100.64.1.1",
            "::1",
            "::ffff:127.0.0.1",
            "fc00::1",
            "fe80::2",
        ] {
            assert!(!public_address(ip.parse().unwrap()));
        }
        assert!(public_address("1.1.1.1".parse().unwrap()));
    }
}
