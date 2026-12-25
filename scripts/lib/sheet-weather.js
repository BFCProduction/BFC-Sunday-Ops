// Hourly weather for the attendance sheet's "Weather" tab.
//
// The tab holds plain values: hour key, temperature (°F), WMO weather code. The
// hour key is the Google Sheets date serial * 24 + the hour on the clock in
// Bethany, OK, which is what the Attendance tab's M8 and N8 formulas look up.

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'
const LATITUDE = 35.5187
const LONGITUDE = -97.6323
const MIN_PAST_DAYS = 14 // look back far enough to fill any hour an earlier run missed
const MAX_PAST_DAYS = 92 // Open-Meteo's limit
const SHEETS_EPOCH_MS = Date.UTC(1899, 11, 30)
const HOUR_MS = 3600000

const chicagoParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric',
})

// Open-Meteo applies one UTC offset to a whole response, so its "local" times
// are an hour off on one side of a clock change. Convert each hour ourselves.
export function hourKey(unixSecs) {
  const p = Object.fromEntries(chicagoParts.formatToParts(new Date(unixSecs * 1000)).map(x => [x.type, Number(x.value)]))
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour) - SHEETS_EPOCH_MS) / HOUR_MS)
}

export function pastDaysNeeded(savedKeys, nowSecs) {
  const last = savedKeys.reduce((max, k) => Math.max(max, k), 0)
  const days = Math.ceil((hourKey(nowSecs) - last) / 24) + 1
  return Math.min(MAX_PAST_DAYS, Math.max(MIN_PAST_DAYS, days))
}

// Rows for past hours the tab does not have yet. Saved hours are never changed.
export function newWeatherRows(hourly, savedKeys, nowSecs) {
  const seen = new Set(savedKeys)
  const rows = []
  hourly.time.forEach((secs, i) => {
    const temp = hourly.temperature_2m[i]
    const code = hourly.weather_code[i]
    const key = hourKey(secs)
    if (secs > nowSecs || temp == null || code == null || seen.has(key)) return
    seen.add(key)
    rows.push([key, temp, code])
  })
  return rows
}

export async function fetchHourlyWeather(pastDays, { attempts = 3, waitMs = 10000 } = {}) {
  const url = `${FORECAST_URL}?${new URLSearchParams({
    latitude: String(LATITUDE), longitude: String(LONGITUDE),
    hourly: 'temperature_2m,weather_code', temperature_unit: 'fahrenheit',
    timeformat: 'unixtime', timezone: 'GMT',
    past_days: String(pastDays), forecast_days: '1',
  })}`
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`Open-Meteo ${res.status}`)
      const { hourly } = await res.json()
      if (!hourly?.time?.length) throw new Error('Open-Meteo returned no hours')
      return hourly
    } catch (err) {
      if (attempt >= attempts) throw err
      console.log(`Weather attempt ${attempt} failed (${err.message}); trying again.`)
      await new Promise(resolve => setTimeout(resolve, waitMs))
    }
  }
}
