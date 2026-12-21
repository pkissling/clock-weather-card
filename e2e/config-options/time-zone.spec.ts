import { WeatherEntityFeature } from '../../src/types'
import { expect, test } from '../utils/fixtures'

test.describe('time_zone', () => {

  test('displays time in configured time_zone', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      cardConfig: 'time_zone: America/New_York',
      date: new Date('2025-06-15T12:00:00Z'),
    })

    // UTC 12:00 → New York 08:00 EDT → "08:00"
    await expect(clockWeatherCard)
      .toContainText('08:00')
  })

  test('falls back to HA time zone when time_zone is not configured', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      timeZone: 'Asia/Tokyo',
      date: new Date('2025-06-15T12:00:00Z'),
    })

    // No card time_zone → uses HA's Tokyo. UTC 12:00 → Tokyo 21:00
    await expect(clockWeatherCard)
      .toContainText('21:00')
  })

  test('falls back to the browser time zone when the user profile uses the local time zone', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      timeZone: 'Asia/Tokyo',
      userTimeZone: 'local',
      date: new Date('2025-06-15T12:00:00Z'),
    })

    // Browser runs in Europe/Berlin (playwright.config.ts) → 14:00, not Tokyo's 21:00
    await expect(clockWeatherCard)
      .toContainText('14:00')
  })

  test('prefers the configured time_zone over the user profile time zone', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      cardConfig: 'time_zone: America/New_York',
      timeZone: 'Asia/Tokyo',
      userTimeZone: 'local',
      date: new Date('2025-06-15T12:00:00Z'),
    })

    await expect(clockWeatherCard)
      .toContainText('08:00')
  })

  test('falls back to HA time zone when configured time_zone is empty', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      cardConfig: 'time_zone: \'\'',
      date: new Date('2025-06-15T12:00:00Z'),
    })

    // Empty → uses HA's Europe/Berlin (CEST, UTC+2). UTC 12:00 → 14:00
    await expect(clockWeatherCard)
      .toContainText('14:00')
  })

  test('renders an error card when configured time_zone is invalid', async ({ setupCard, cardErrorMessage }) => {
    await setupCard({
      cardConfig: 'time_zone: NotARealTimeZone',
      date: new Date('2025-06-15T12:00:00Z'),
    })

    await cardErrorMessage()
      .toContain('Config option "time_zone" has invalid value "NotARealTimeZone", expected an IANA time zone such as "Europe/Berlin"')
  })

  test('date segment respects configured time_zone', async ({ setupCard, clockWeatherCard }) => {
    // 2025-01-15T23:30:00Z = 2025-01-16T12:30:00 NZDT (Auckland +13)
    await setupCard({
      cardConfig: 'time_zone: Pacific/Auckland',
      date: new Date('2025-01-15T23:30:00Z'),
    })

    // In Auckland it's already the 16th. en-GB DATE_FULL
    await expect(clockWeatherCard)
      .toContainText('16 January 2025')
  })

  test('updates time_zone at runtime when the config changes (no reload)', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      cardConfig: 'time_zone: America/New_York',
      date: new Date('2025-06-15T12:00:00Z'),
    })
    // UTC 12:00 → New York 08:00 EDT
    await expect(clockWeatherCard)
      .toContainText('08:00')

    await setupCard({
      cardConfig: 'time_zone: Asia/Tokyo',
      date: new Date('2025-06-15T12:00:00Z'),
    })

    // UTC 12:00 → Tokyo 21:00
    await expect(clockWeatherCard)
      .toContainText('21:00')
  })

  test('reads daily forecast datetimes without an offset as local times of the configured time_zone', async ({ setupCard, clockWeatherCard }) => {
    // Browser runs in Europe/Berlin (playwright.config.ts), six hours ahead of New York
    await setupCard({
      cardConfig: 'time_zone: America/New_York',
      date: new Date('2025-09-14T16:00:00Z'),
      weather: {
        temperature: 15,
        forecast_daily: [
          { datetime: '2025-09-14T00:00:00', condition: 'sunny', templow: 10, temperature: 20 },
          { datetime: '2025-09-15T00:00:00', condition: 'cloudy', templow: 10, temperature: 21 },
          { datetime: '2025-09-16T00:00:00', condition: 'rainy', templow: 10, temperature: 22 },
        ],
      },
    })

    const items = clockWeatherCard.locator('clock-weather-card-forecast-list-item')
    await expect(items.locator('.label'))
      .toHaveText(['Sun', 'Mon', 'Tue'])
    await expect(items.locator('.temperature-high'))
      .toHaveText(['20°C', '21°C', '22°C'])
  })

  test('reads twice-daily forecast datetimes without an offset as local times of the configured time_zone', async ({ setupCard, clockWeatherCard }) => {
    // Noon in the browser's Europe/Berlin is already the next day in Kiritimati (UTC+14)
    await setupCard({
      cardConfig: 'time_zone: Pacific/Kiritimati',
      date: new Date('2025-09-14T00:00:00Z'),
      weather: {
        temperature: 15,
        supportedFeatures: [WeatherEntityFeature.FORECAST_TWICE_DAILY],
        forecast_twice_daily: [
          { datetime: '2025-09-14T06:00:00', is_daytime: true, condition: 'sunny', temperature: 20 },
          { datetime: '2025-09-14T18:00:00', is_daytime: false, condition: 'clear-night', temperature: 10 },
          { datetime: '2025-09-15T06:00:00', is_daytime: true, condition: 'rainy', temperature: 18 },
          { datetime: '2025-09-15T18:00:00', is_daytime: false, condition: 'cloudy', temperature: 8 },
        ],
      },
    })

    const items = clockWeatherCard.locator('clock-weather-card-forecast-list-item')
    await expect(items.locator('.label'))
      .toHaveText(['Sun', 'Mon'])
    await expect(items.locator('.temperature-high'))
      .toHaveText(['20°C', '18°C'])
  })

})
