type Period = {
  dt: number
  main: { temp_min: number; temp_max: number }
  weather: { icon: string; description: string }[]
  pop: number
}
export type Forecast = { city: { timezone: number }; list: Period[] }

export function forecastDays({ city, list }: Forecast) {
  const groups = new Map<string, Period[]>()
  const local = (p: Period) => new Date((p.dt + city.timezone) * 1000)
  for (const period of list) {
    const day = local(period).toISOString().slice(0, 10)
    const samples = groups.get(day) ?? []
    samples.push(period)
    groups.set(day, samples)
  }
  // A rolling 120-hour response can span six dates. Skip the tail of today in that case.
  return [...groups.keys()]
    .sort()
    .slice(-5)
    .map((date) => {
      const samples = groups.get(date)!
      const noonDistance = (p: Period) =>
        Math.abs(local(p).getUTCHours() * 60 + local(p).getUTCMinutes() - 720)
      const typical = samples.reduce((best, p) => (noonDistance(p) < noonDistance(best) ? p : best))
      return {
        date,
        condition: typical.weather[0],
        min: Math.min(...samples.map((p) => p.main.temp_min)),
        max: Math.max(...samples.map((p) => p.main.temp_max)),
        precipitation: Math.round(100 * Math.max(...samples.map((p) => p.pop))),
        partial: samples.length < 8,
      }
    })
}
