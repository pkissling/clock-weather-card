import type { DailyWeatherForecast, WeatherForecast } from '../../../../src/types'
import { expandPanel, openEditor, saveEditor } from '../../../utils/editor'
import { expect, test } from '../../../utils/fixtures'

const daily = (wind: Record<string, unknown>[]): DailyWeatherForecast[] => wind.map((values, i) => ({
  datetime: `2025-09-${14 + i}T00:00:00+00:00`,
  condition: 'cloudy',
  templow: 5,
  temperature: 14,
  ...values,
}))

const ENABLED = { sections: { forecast_list: { show_winds: true } } }
const WIND_ROWS = daily([
  { wind_speed: 9.1, wind_gust_speed: 16.5 },
  { wind_speed: 9.5, wind_gust_speed: 18.1 },
])

test.describe('sections.forecast_list.show_winds', () => {
  test('leaves the wind column hidden by default', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ weather: { forecast_daily: WIND_ROWS } })

    await expect(clockWeatherCard.locator('.wind'))
      .toHaveCount(0)
    await expect(clockWeatherCard.locator('clock-weather-card-forecast-list .rows'))
      .not.toHaveAttribute('data-show-winds')
  })

  test('rounds wind and gusts independently and places them after the high temperature', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ cardConfig: ENABLED, weather: { forecast_daily: WIND_ROWS } })

    const items = clockWeatherCard.locator('clock-weather-card-forecast-list-item')
    await expect(items.locator('.wind'))
      .toHaveText(['9 / 17', '10 / 18'])
    await expect(items.locator('.temperature-high + .wind'))
      .toHaveCount(2)
    await expect(items.locator('.bar-fill'))
      .toHaveCount(2)
  })

  test('keeps calm wind and missing or non-numeric values distinct', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      cardConfig: ENABLED,
      weather: { forecast_daily: daily([
        { wind_speed: 0, wind_gust_speed: 0 },
        { wind_speed: 4.4 },
        { wind_gust_speed: 7.5 },
        { wind_speed: null, wind_gust_speed: null },
        { wind_speed: '9.5', wind_gust_speed: 'unavailable' },
      ]) },
    })

    await expect(clockWeatherCard.locator('.wind'))
      .toHaveText(['0 / 0', '4 / -', '- / 8', '- / -', '- / -'])
  })

  test('toggles winds without changing the existing row values (no reload)', async ({ setupCard, clockWeatherCard }) => {
    const weather = { forecast_daily: WIND_ROWS }
    await setupCard({ cardConfig: ENABLED, weather })
    const temperatures = await clockWeatherCard.locator('.temperature-high')
      .allTextContents()
    await expect(clockWeatherCard.locator('.wind'))
      .toHaveCount(2)

    await setupCard({ cardConfig: { sections: { forecast_list: { show_winds: false } } }, weather })
    await expect(clockWeatherCard.locator('.wind'))
      .toHaveCount(0)
    await expect(clockWeatherCard.locator('.temperature-high'))
      .toHaveText(temperatures)

    await setupCard({ cardConfig: ENABLED, weather })
    await expect(clockWeatherCard.locator('.wind'))
      .toHaveText(['9 / 17', '10 / 18'])
  })

  test('uses the forecast list weather entity', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      cardConfig: { sections: { forecast_list: { show_winds: true, weather_entity: 'weather.mock_weather_2' } } },
      weather: { forecast_daily: daily([{ wind_speed: 1, wind_gust_speed: 2 }]) },
      secondaryWeather: { forecast_daily: WIND_ROWS },
    })

    await expect(clockWeatherCard.locator('.wind'))
      .toHaveText(['9 / 17', '10 / 18'])
  })

  test('shows the corresponding hourly forecast values', async ({ setupCard, clockWeatherCard }) => {
    const hourly: WeatherForecast[] = [
      { datetime: '2025-09-14T08:00:00+00:00', condition: 'cloudy', temperature: 10, wind_speed: 3.5, wind_gust_speed: 8.1 },
      { datetime: '2025-09-14T09:00:00+00:00', condition: 'cloudy', temperature: 11, wind_speed: 5.1, wind_gust_speed: 9.5 },
    ] as WeatherForecast[]
    await setupCard({
      cardConfig: { sections: { forecast_list: { show_winds: true, forecast_type: 'hourly' } } },
      weather: { forecast_hourly: hourly },
    })

    await expect(clockWeatherCard.locator('.wind'))
      .toHaveText(['4 / 8', '5 / 10'])
  })

  test('supports a non-temperature bar without replacing its value', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({
      cardConfig: { sections: { forecast_list: { show_winds: true, attribute: 'humidity' } } },
      weather: { forecast_daily: daily([{ humidity: 80, wind_speed: 9.5, wind_gust_speed: 17 }]) },
    })

    await expect(clockWeatherCard.locator('.temperature-high'))
      .toHaveText('80%')
    await expect(clockWeatherCard.locator('.wind'))
      .toHaveText('10 / 17')
  })

  test('rejects a non-boolean value', async ({ setupCard, cardErrorMessage }) => {
    await setupCard({ cardConfig: 'sections: { forecast_list: { show_winds: yes } }' })

    await cardErrorMessage()
      .toContain('Config option "sections.forecast_list.show_winds" has invalid value "yes", expected true or false')
  })
})

test.describe('Show winds in the GUI editor', () => {
  test.use({ freshPage: true })

  test('enables winds and removes the default again while preserving other settings', async ({ page, setupCard }) => {
    const cardConfig = { sections: { forecast_list: { bar_thickness: '20%' } } }
    await setupCard({ cardConfig })
    let editor = await openEditor(page)
    await expandPanel(editor, 'Forecast list')
    const windToggle = editor.getByText('Show winds', { exact: true })
    await windToggle.click()
    expect(await saveEditor(page))
      .toEqual({ entity: 'weather.mock_weather', sections: { forecast_list: { bar_thickness: '20%', show_winds: true } } })

    editor = await openEditor(page)
    await expandPanel(editor, 'Forecast list')
    await editor.getByText('Show winds', { exact: true })
      .click()
    expect(await saveEditor(page))
      .toEqual({ entity: 'weather.mock_weather', ...cardConfig })
  })
})
