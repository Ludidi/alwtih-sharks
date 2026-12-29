use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use std::{
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};
use tauri::{Emitter, Manager};

fn config(window: &tauri::Window) -> Result<PathBuf, &'static str> {
    window
        .app_handle()
        .path()
        .app_config_dir()
        .map_err(|_| "storage")
}

fn local_key(dir: &Path) -> Result<Option<String>, &'static str> {
    match std::fs::read_to_string(dir.join("openweather.key")) {
        Ok(key) if !key.trim().is_empty() => Ok(Some(key)),
        Ok(_) => Ok(None),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err("storage"),
    }
}

fn environment_key() -> Option<String> {
    std::env::var("OPENWEATHER_API_KEY")
        .ok()
        .filter(|s| !s.trim().is_empty())
}

fn save_private(path: &Path, bytes: &[u8]) -> Result<(), &'static str> {
    let dir = path.parent().ok_or("storage")?;
    std::fs::create_dir_all(dir).map_err(|_| "storage")?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "storage")?;
    tmp.write_all(bytes).map_err(|_| "storage")?;
    tmp.as_file().sync_all().map_err(|_| "storage")?;
    tmp.persist(path).map_err(|_| "storage")?;
    Ok(())
}

fn remove(path: &Path) -> Result<(), &'static str> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(_) => Err("storage"),
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Preference {
    Status,
    Toggle { enabled: bool },
    Save { key: String },
    Remove,
}

#[derive(Serialize, Clone)]
pub struct WeatherStatus {
    enabled: bool,
    source: &'static str,
}

fn preferences(dir: &Path, action: Preference) -> Result<WeatherStatus, &'static str> {
    let disabled = dir.join("weather.disabled");
    let file = dir.join("openweather.key");
    match action {
        Preference::Status => {}
        Preference::Toggle { enabled: true } => remove(&disabled)?,
        Preference::Toggle { enabled: false } => save_private(&disabled, b"")?,
        Preference::Remove => remove(&file)?,
        Preference::Save { key } => {
            let key = key.trim();
            if key.len() != 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("invalid");
            }
            save_private(&file, key.as_bytes())?;
        }
    }
    Ok(WeatherStatus {
        enabled: !disabled.try_exists().map_err(|_| "storage")?,
        source: if local_key(dir)?.is_some() {
            "local"
        } else if environment_key().is_some() {
            "environment"
        } else {
            "none"
        },
    })
}

#[tauri::command]
pub fn weather_preferences(
    window: tauri::Window,
    action: Preference,
) -> Result<WeatherStatus, &'static str> {
    let changed = !matches!(action, Preference::Status);
    if window.label() != "settings" && (changed || window.label() != "main") {
        return Err("blocked");
    }
    let status = preferences(&config(&window)?, action)?;
    if changed {
        let _ = window.emit_to("main", "weather-changed", &status);
    }
    Ok(status)
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Query {
    Current { lat: f64, lon: f64, zh: bool },
    Forecast { lat: f64, lon: f64, zh: bool },
    Search { city: String },
}

impl Query {
    fn url(&self) -> Result<Url, &'static str> {
        let mut url = Url::parse("https://api.openweathermap.org").map_err(|_| "invalid")?;
        match self {
            Self::Current { lat, lon, zh } | Self::Forecast { lat, lon, zh } => {
                if !(-90.0..=90.0).contains(lat) || !(-180.0..=180.0).contains(lon) {
                    return Err("invalid");
                }
                if matches!(self, Self::Forecast { .. }) {
                    url.set_path("/data/2.5/forecast");
                    url.query_pairs_mut().append_pair("cnt", "40");
                } else {
                    url.set_path("/data/2.5/weather");
                }
                url.query_pairs_mut()
                    .append_pair("lat", &lat.to_string())
                    .append_pair("lon", &lon.to_string())
                    .append_pair("units", "metric")
                    .append_pair("lang", if *zh { "zh_cn" } else { "en" });
            }
            Self::Search { city } => {
                let city = city.trim();
                if city.is_empty() || city.chars().count() > 80 {
                    return Err("invalid");
                }
                url.set_path("/geo/1.0/direct");
                url.query_pairs_mut()
                    .append_pair("q", city)
                    .append_pair("limit", "5");
            }
        }
        Ok(url)
    }
}

#[derive(Deserialize, Serialize)]
struct Conditions {
    icon: String,
    description: String,
}
#[derive(Deserialize, Serialize)]
struct Metrics {
    temp: f64,
    feels_like: f64,
    humidity: f64,
}
#[derive(Deserialize, Serialize)]
struct Wind {
    speed: f64,
}
#[derive(Deserialize, Serialize)]
pub struct Current {
    main: Metrics,
    weather: Vec<Conditions>,
    wind: Wind,
    dt: i64,
    timezone: i32,
}
#[derive(Deserialize, Serialize)]
struct Names {
    zh: Option<String>,
}
#[derive(Deserialize, Serialize)]
pub struct Location {
    name: String,
    local_names: Option<Names>,
    country: String,
    state: Option<String>,
    lat: f64,
    lon: f64,
}
#[derive(Deserialize, Serialize)]
struct ForecastCity {
    timezone: i32,
}
#[derive(Deserialize, Serialize)]
struct Temperatures {
    temp_min: f64,
    temp_max: f64,
}
#[derive(Deserialize, Serialize)]
struct Period {
    dt: i64,
    main: Temperatures,
    weather: Vec<Conditions>,
    pop: f64,
}
#[derive(Deserialize, Serialize)]
pub struct Forecast {
    city: ForecastCity,
    list: Vec<Period>,
}
#[derive(Serialize)]
#[serde(untagged)]
pub enum Response {
    Weather(Current),
    Forecast(Forecast),
    Cities(Vec<Location>),
}

#[tauri::command]
pub async fn openweather(window: tauri::Window, query: Query) -> Result<Response, &'static str> {
    if window.label() != "main" {
        return Err("blocked");
    }
    let mut url = query.url()?;
    let dir = config(&window)?;
    if dir
        .join("weather.disabled")
        .try_exists()
        .map_err(|_| "storage")?
    {
        return Err("disabled");
    }
    let secret = local_key(&dir)?.or_else(environment_key).ok_or("missing")?;
    let key = secret.trim();
    url.query_pairs_mut().append_pair("appid", key);
    // The API authenticates via query string. Never forward redirects, URLs or raw errors.
    let client = Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .build()
        .map_err(|_| "network")?;
    let mut response = client.get(url).send().await.map_err(|_| "network")?;
    match response.status().as_u16() {
        200 => {}
        401 | 403 => return Err("key"),
        429 => return Err("limit"),
        _ => return Err("network"),
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        if data.len() + chunk.len() > 128 * 1024 {
            return Err("format");
        }
        data.extend_from_slice(&chunk);
    }
    match query {
        Query::Current { .. } => {
            let weather: Current = serde_json::from_slice(&data).map_err(|_| "format")?;
            if weather.weather.is_empty() {
                return Err("format");
            }
            Ok(Response::Weather(weather))
        }
        Query::Forecast { .. } => {
            let data: Forecast = serde_json::from_slice(&data).map_err(|_| "format")?;
            if data.list.is_empty()
                || data
                    .list
                    .iter()
                    .any(|p| p.weather.is_empty() || !(0.0..=1.0).contains(&p.pop))
            {
                return Err("format");
            }
            Ok(Response::Forecast(data))
        }
        Query::Search { .. } => serde_json::from_slice(&data)
            .map(Response::Cities)
            .map_err(|_| "format"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_settings_never_return_credentials_and_preserve_key_while_hidden() {
        let dir = tempfile::tempdir().unwrap();
        let apply = |action| preferences(dir.path(), action);
        assert!(apply(Preference::Status).unwrap().enabled);
        let secret = "ab".repeat(16);
        let status = apply(Preference::Save {
            key: secret.clone(),
        })
        .unwrap();
        assert_eq!(
            serde_json::to_value(status).unwrap(),
            serde_json::json!({"source":"local","enabled":true})
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                dir.path()
                    .join("openweather.key")
                    .metadata()
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o777,
                0o600
            );
        }
        assert!(
            !apply(Preference::Toggle { enabled: false })
                .unwrap()
                .enabled
        );
        assert!(
            apply(Preference::Save {
                key: "invalid".into()
            })
            .is_err()
        );
        assert_eq!(local_key(dir.path()).unwrap(), Some(secret));
        assert!(apply(Preference::Toggle { enabled: true }).unwrap().enabled);
        let replacement = "cd".repeat(16);
        apply(Preference::Save {
            key: replacement.clone(),
        })
        .unwrap();
        assert_eq!(local_key(dir.path()).unwrap(), Some(replacement));
        apply(Preference::Remove).unwrap();
        assert!(local_key(dir.path()).unwrap().is_none());
    }

    #[test]
    fn current_weather_uses_metric_and_validates_coordinates() {
        let url = Query::Current {
            lat: 31.2304,
            lon: 121.4737,
            zh: true,
        }
        .url()
        .unwrap();
        assert_eq!(
            url.as_str(),
            "https://api.openweathermap.org/data/2.5/weather?lat=31.2304&lon=121.4737&units=metric&lang=zh_cn"
        );
        assert!(
            Query::Current {
                lat: 91.,
                lon: 0.,
                zh: false
            }
            .url()
            .is_err()
        );
    }
    #[test]
    fn forecast_requests_forty_metric_periods() {
        let query: Query =
            serde_json::from_str(r#"{"kind":"forecast","lat":31.2,"lon":121.5,"zh":false}"#)
                .unwrap();
        let url = query.url().unwrap();
        assert_eq!(
            url.as_str(),
            "https://api.openweathermap.org/data/2.5/forecast?cnt=40&lat=31.2&lon=121.5&units=metric&lang=en"
        );
    }
    #[test]
    fn city_is_only_a_query_value() {
        let url = Query::Search {
            city: "上海&appid=other".into(),
        }
        .url()
        .unwrap();
        assert_eq!(url.host_str(), Some("api.openweathermap.org"));
        assert_eq!(url.query_pairs().count(), 2);
        assert_eq!(url.query_pairs().next().unwrap().1, "上海&appid=other");
        assert!(Query::Search { city: " ".into() }.url().is_err());
    }
}
