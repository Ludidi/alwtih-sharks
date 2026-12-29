import { listen } from "@tauri-apps/api/event"
import { weatherPreferences, type WeatherStatus } from "./weather-preferences"
import { forecastDays, type Forecast } from "./forecast"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { invoke } from "@tauri-apps/api/core"
import { openUrl } from "@tauri-apps/plugin-opener"
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  Moon,
  RefreshCw,
  Search,
  Sun,
  Thermometer,
  Wind,
  X,
} from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

type City = {
  name: string
  local_names?: { zh?: string }
  state?: string
  country: string
  lat: number
  lon: number
}
type Reading = {
  weather: { icon: string; description: string }[]
  main: { temp: number; feels_like: number; humidity: number }
  wind: { speed: number }
  dt: number
  timezone: number
}
type Snapshot = { city: City; zh: boolean; value: Reading; fetched: number }
const shanghai: City = {
  name: "Shanghai",
  local_names: { zh: "上海" },
  country: "CN",
  lat: 31.2304,
  lon: 121.4737,
}
const key = "sharks.weather.v1"
const interval = 15 * 60_000
const cityName = (city: City, zh: boolean) => (zh && city.local_names?.zh) || city.name
const degrees = (value: number) => Math.round(value) + "°"
function restored(): Snapshot | undefined {
  try {
    const item = JSON.parse(localStorage.getItem(key) ?? "null") as Snapshot | null
    if (
      item?.city?.name &&
      Number.isFinite(item.city.lat) &&
      Number.isFinite(item.city.lon) &&
      item.value?.weather?.[0]?.icon &&
      item.value.main &&
      item.value.wind &&
      Number.isFinite(item.fetched)
    )
      return item
  } catch {
    /* Ignore unavailable or stale storage. */
  }
}
function weatherIcon(icon: string) {
  const night = icon.endsWith("n")
  switch (icon.slice(0, 2)) {
    case "01":
      return night ? Moon : Sun
    case "02":
      return night ? CloudMoon : CloudSun
    case "09":
    case "10":
      return CloudRain
    case "11":
      return CloudLightning
    case "13":
      return CloudSnow
    case "50":
      return CloudFog
    default:
      return Cloud
  }
}
function message(code: string, zh: boolean) {
  switch (code) {
    case "missing":
      return zh ? "请在设置的天气页面配置 API Key" : "Add an API key in Settings → Weather."
    case "key":
      return zh ? "OpenWeather 密钥未获授权" : "OpenWeather key not authorized."
    case "limit":
      return zh ? "已达到 OpenWeather 请求上限" : "OpenWeather request limit reached."
    default:
      return zh ? "天气服务暂不可用" : "Weather service unavailable."
  }
}

function Outlook({ city, zh, revision }: { city: City; zh: boolean; revision: number }) {
  const [days, setDays] = useState<ReturnType<typeof forecastDays>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setFailed(false)
    const id = city.lat + "," + city.lon + "," + zh
    const cached = forecastCache
    if (cached?.id === id && cached.revision === revision && Date.now() - cached.at < interval) {
      setDays(cached.days)
      return
    }
    const timer = setTimeout(() => {
      void invoke<Forecast>("openweather", { query: { kind: "forecast", lat: city.lat, lon: city.lon, zh } })
        .then((data) => {
          if (!live) return
          const days = forecastDays(data)
          forecastCache = { id, days, at: Date.now(), revision }
          setDays(days)
        })
        .catch(() => {
          if (live) setFailed(true)
        })
    }, 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [city, zh, revision])
  const weekday = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { weekday: "short", timeZone: "UTC" })
  const rain = zh ? "各时段最高降水概率" : "Highest 3-hour precipitation probability"
  return (
    <section data-forecast="" className="flex flex-col gap-1.5 tabular-nums">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{zh ? "未来 5 天" : "5-day forecast"}</span>
        <span>{zh ? "降水 · 最低 / 最高" : "Precip. · Low / High"}</span>
      </div>
      {days?.map((day) => {
        const Symbol = weatherIcon(day.condition.icon)
        return (
          <div
            key={day.date}
            data-forecast-date={day.date}
            className="grid grid-cols-[3.1rem_1fr_2.3rem_2rem_2rem] items-center gap-1 py-0.5"
          >
            <time dateTime={day.date} title={day.date}>
              {weekday.format(new Date(day.date))}
              {day.partial ? " *" : ""}
            </time>
            <span className="flex min-w-0 items-center gap-1.5" title={day.condition.description}>
              <Symbol size={15} className="shrink-0" />
              <span className="truncate">{day.condition.description}</span>
            </span>
            <span title={rain} className="text-end text-muted-foreground">
              {day.precipitation}%
            </span>
            <span className="text-end text-muted-foreground">{degrees(day.min)}</span>
            <span className="text-end font-medium">{degrees(day.max)}</span>
          </div>
        )
      })}
      {days?.some((d) => d.partial) && (
        <span className="text-[11px] text-muted-foreground">{zh ? "* 仅覆盖部分时段" : "* Partial day"}</span>
      )}
      {failed ? (
        <span role="status" className="text-muted-foreground">
          {zh ? "预报更新失败" : "Forecast update failed"}
        </span>
      ) : (
        !days && <span className="text-muted-foreground">{zh ? "正在获取预报…" : "Loading forecast…"}</span>
      )}
    </section>
  )
}
let forecastCache:
  { id: string; days: ReturnType<typeof forecastDays>; at: number; revision: number } | undefined

export function Weather() {
  const [enabled, setEnabled] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let live = true,
      changed = false
    const subscription = listen<WeatherStatus>("weather-changed", ({ payload }) => {
      if (!live) return
      changed = true
      forecastCache = undefined
      setEnabled(payload.enabled && payload.source !== "none")
      setRevision((n) => n + 1)
    })
    void subscription
      .then(() => weatherPreferences())
      .then((status) => {
        if (live && !changed) setEnabled(status.enabled && status.source !== "none")
      })
      .catch(() => {
        if (live) setEnabled(false)
      })
    return () => {
      live = false
      void subscription.then((stop) => stop()).catch(console.warn)
    }
  }, [])
  return enabled ? <WeatherWidget key={revision} reconfigured={revision > 0} /> : null
}

function WeatherWidget({ reconfigured }: { reconfigured: boolean }) {
  const { i18n } = useTranslation()
  const zh = i18n.language.startsWith("zh")
  const [snapshot, setSnapshot] = useState(restored)
  const [city, choose] = useState(snapshot?.city ?? shanghai)
  const [revision, refresh] = useState(reconfigured ? 1 : 0)
  const [loading, load] = useState(false)
  const [error, fail] = useState("")
  const [editing, edit] = useState(false)
  const [query, type] = useState("")
  const [results, show] = useState<City[]>()
  const [searching, search] = useState(false)
  const [searchError, searchFail] = useState("")
  const value = snapshot?.city === city ? snapshot.value : undefined
  const condition = value?.weather[0]
  const Icon = weatherIcon(condition?.icon ?? "")
  const name = cityName(city, zh)
  const label = zh ? "天气" : "Weather"
  const hint =
    condition && value
      ? [
          name,
          condition.description,
          degrees(value.main.temp) + "C",
          (zh ? "湿度 " : "Humidity ") + value.main.humidity + "%",
        ].join(" · ")
      : name + " · " + label
  useEffect(() => {
    let live = true,
      busy = false
    const fetchWeather = async () => {
      if (busy) return
      busy = true
      load(true)
      fail("")
      try {
        const data = await invoke<Reading>("openweather", {
          query: { kind: "current", lat: city.lat, lon: city.lon, zh },
        })
        if (!live) return
        const next = { city, zh, value: data, fetched: Date.now() }
        setSnapshot(next)
        try {
          localStorage.setItem(key, JSON.stringify(next))
        } catch {
          /* Continue with the in-memory reading. */
        }
      } catch (e) {
        if (live) fail(String(e))
      } finally {
        busy = false
        if (live) load(false)
      }
    }
    const cache = restored()
    const age =
      cache && cache.city.lat === city.lat && cache.city.lon === city.lon && cache.zh === zh
        ? Date.now() - cache.fetched
        : interval
    const wait = revision || age < 0 ? 0 : Math.max(0, interval - age)
    let timer: number
    const first = window.setTimeout(() => {
      void fetchWeather()
      timer = window.setInterval(fetchWeather, interval)
    }, wait)
    return () => {
      live = false
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [city, zh, revision])

  async function findCity() {
    if (!query.trim() || searching) return
    search(true)
    searchFail("")
    show(undefined)
    try {
      show(await invoke<City[]>("openweather", { query: { kind: "search", city: query.trim() } }))
    } catch (e) {
      searchFail(String(e))
    } finally {
      search(false)
    }
  }
  const button =
    "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
  const change = zh ? "切换城市" : "Change city"
  const update = zh ? "刷新天气" : "Refresh weather"
  const observed = value
    ? new Date((value.dt + value.timezone) * 1000).toLocaleString(zh ? "zh-CN" : "en-GB", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "UTC",
      })
    : ""
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) edit(false)
      }}
    >
      <PopoverTrigger
        data-weather=""
        aria-label={hint}
        title={hint}
        className="pointer-events-auto me-1 inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs tabular-nums text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Icon size={15} />
        {value ? degrees(value.main.temp) : loading ? "…" : "—"}
        {value && (
          <span className="ms-1 inline-flex items-center gap-0.5" data-weather-humidity="">
            <Droplets size={13} />
            {value.main.humidity}%
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        data-overlay=""
        data-weather-panel=""
        aria-label={label}
        align="end"
        side="top"
        className="max-h-[80vh] w-72 gap-3 overflow-y-auto p-3 text-xs"
      >
        <div className="flex items-center gap-1">
          <strong className="me-auto truncate text-sm font-medium">{name}</strong>
          <button
            className={button}
            aria-label={change}
            title={change}
            aria-expanded={editing}
            onClick={() => {
              edit(!editing)
              show(undefined)
              type("")
              searchFail("")
            }}
          >
            {editing ? <X size={14} /> : <Search size={14} />}
          </button>
          <button
            className={button}
            aria-label={update}
            title={update}
            disabled={loading}
            onClick={() => refresh((n) => n + 1)}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
        {editing && (
          <div>
            <form
              className="flex items-center gap-1 rounded-md border px-1"
              onSubmit={(e) => {
                e.preventDefault()
                void findCity()
              }}
            >
              <input
                autoFocus
                className="h-7 min-w-0 flex-1 bg-transparent px-1 outline-none"
                value={query}
                onChange={(e) => {
                  type(e.target.value)
                  show(undefined)
                  searchFail("")
                }}
                disabled={searching}
                maxLength={80}
                aria-label={change}
                placeholder={zh ? "输入城市名或拼音" : "Enter city name"}
              />
              <button
                className={button}
                disabled={searching || !query.trim()}
                aria-label={zh ? "搜索" : "Search"}
              >
                {searching ? <RefreshCw className="animate-spin" size={13} /> : <Search size={13} />}
              </button>
            </form>
            {results?.map((place) => (
              <button
                key={place.lat + "," + place.lon}
                className="mt-1 flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-muted"
                onClick={() => {
                  choose(place)
                  refresh((n) => n + 1)
                  edit(false)
                }}
              >
                <span className="truncate">{cityName(place, zh)}</span>
                <span className="truncate text-muted-foreground">
                  {[place.state, place.country].filter(Boolean).join(", ")}
                </span>
              </button>
            ))}
            {results?.length === 0 && (
              <p className="pt-2 text-muted-foreground">
                {zh ? "未找到城市，请试试拼音或英文名" : "No matching cities"}
              </p>
            )}
            {searchError && <p className="pt-2 text-muted-foreground">{message(searchError, zh)}</p>}
          </div>
        )}
        {value && (
          <>
            <div className="flex items-center gap-2 py-1">
              <Icon size={28} strokeWidth={1.6} />
              <span className="text-2xl font-medium tabular-nums">{degrees(value.main.temp)}C</span>
              <span className="ms-auto text-muted-foreground">{condition?.description}</span>
            </div>
            <div className="flex justify-between border-y py-2.5 text-muted-foreground">
              {(
                [
                  [Thermometer, zh ? "体感" : "Feels like", degrees(value.main.feels_like) + "C"],
                  [Droplets, zh ? "湿度" : "Humidity", value.main.humidity + "%"],
                  [Wind, zh ? "风速" : "Wind", value.wind.speed + " m/s"],
                ] as const
              ).map(([Symbol, text, n]) => (
                <div key={text} className="flex flex-col gap-1">
                  <span className="flex items-center gap-1">
                    <Symbol size={12} />
                    {text}
                  </span>
                  <span className="text-foreground tabular-nums">{n}</span>
                </div>
              ))}
            </div>
          </>
        )}
        {!editing && (
          <Outlook key={city.lat + "," + city.lon + "," + zh} city={city} zh={zh} revision={revision} />
        )}
        {error && (
          <p role="status" className="text-muted-foreground">
            {message(error, zh)}
          </p>
        )}
        {!value && loading && (
          <p className="text-muted-foreground">{zh ? "正在获取天气…" : "Loading weather…"}</p>
        )}
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>{observed}</span>
          <button
            className="cursor-pointer hover:underline"
            onClick={() => void openUrl("https://openweathermap.org/")}
          >
            OpenWeather ↗
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
