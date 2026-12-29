import type { DailyWeatherForecast } from '../../../../src/types'
import { expect, test } from '../../../utils/fixtures'
import { dailyForecast, DEFAULT_DATE } from '../../../utils/test-utils'

const FORECAST_DAILY: DailyWeatherForecast[] = dailyForecast(DEFAULT_DATE, ['sunny', 'cloudy', 'rainy'], i => [
  { templow: 10, temperature: 20, precipitation_probability: 20 },
  { templow: 11, temperature: 21, precipitation_probability: 80 },
  { templow: 12, temperature: 22 },
][i])

const listConfig = (secondaryAttribute: string): string => `
  sections:
    forecast_list:
      secondary_attribute: ${secondaryAttribute}
`

test.describe('sections.forecast_list.secondary_attribute', () => {
  test('shows the secondary attribute right of the high temperature', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ cardConfig: listConfig('precipitation_probability'), weather: { forecast_daily: FORECAST_DAILY } })

    const items = clockWeatherCard.locator('clock-weather-card-forecast-list-item')
    await expect(items)
      .toHaveCount(3)
    await expect(items.locator('.secondary-attribute'))
      .toHaveText(['20%', '80%', ''])
  })

  test('toggles secondary attribute visibility when clicking the forecast list', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ cardConfig: listConfig('precipitation_probability'), weather: { forecast_daily: FORECAST_DAILY } })

    const rows = clockWeatherCard.locator('clock-weather-card-forecast-list .rows')
    const secondary = clockWeatherCard.locator('clock-weather-card-forecast-list-item .secondary-attribute')
    await expect(secondary)
      .toHaveCount(3)

    await rows.click()
    await expect(secondary)
      .toHaveCount(0)

    await rows.click()
    await expect(secondary)
      .toHaveCount(3)
  })

  test('applies secondary_attribute at runtime when the config changes (no reload)', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ weather: { forecast_daily: FORECAST_DAILY } })
    const secondary = clockWeatherCard.locator('clock-weather-card-forecast-list-item .secondary-attribute')
    await expect(secondary)
      .toHaveCount(0)

    await setupCard({ cardConfig: listConfig('precipitation_probability'), weather: { forecast_daily: FORECAST_DAILY } })

    await expect(secondary)
      .toHaveText(['20%', '80%', ''])
  })

  test('rejects a non-string secondary_attribute', async ({ setupCard, cardErrorMessage }) => {
    await setupCard({ cardConfig: listConfig('5') })

    await cardErrorMessage()
      .toContain('Config option "sections.forecast_list.secondary_attribute" has invalid value "5", expected a non-empty string')
  })
})
