import type { Locator } from '@playwright/test'

import { expect, test } from '../utils/fixtures'

const paintedPixels = (canvas: Locator): Promise<number> => canvas.evaluate((el: HTMLCanvasElement) => {
  const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height)
  let count = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) count++
  return count
})

test.describe('weather_animation', () => {
  test('is off by default', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ weather: { state: 'rainy' } })

    await expect(clockWeatherCard.locator('clock-weather-card-header'))
      .toBeVisible()
    await expect(clockWeatherCard.locator('clock-weather-card-weather-animation'))
      .toHaveCount(0)
  })

  test('lets rain fall behind the content while it rains', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ cardConfig: 'weather_animation: true', weather: { state: 'rainy' } })

    const animation = clockWeatherCard.locator('clock-weather-card-weather-animation')
    const canvas = animation.locator('canvas')
    await expect.poll(() => paintedPixels(canvas))
      .toBeGreaterThan(0)
    const first = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL()))
      .not.toBe(first)

    await expect(animation)
      .toHaveAttribute('aria-hidden', 'true')
    await expect(animation)
      .toHaveCSS('pointer-events', 'none')
    await expect(clockWeatherCard.locator('.card-content'))
      .toHaveCSS('position', 'relative')
    // The canvas fills the card inside its 1px border.
    const [cardBox, canvasBox] = await Promise.all([clockWeatherCard.locator('ha-card')
      .boundingBox(), canvas.boundingBox()])
    expect(canvasBox!.width)
      .toBeCloseTo(cardBox!.width - 2, 0)
    expect(canvasBox!.height)
      .toBeCloseTo(cardBox!.height - 2, 0)
  })

  for (const state of ['sunny', 'partlycloudy', 'cloudy', 'fog', 'hail', 'lightning', 'lightning-rainy', 'pouring', 'rainy', 'snowy', 'snowy-rainy', 'windy', 'windy-variant', 'windy-exceptional']) {
    test(`animates ${state}`, async ({ setupCard, clockWeatherCard }) => {
      await setupCard({ cardConfig: 'weather_animation: true', weather: { state } })

      await expect.poll(() => paintedPixels(clockWeatherCard.locator('clock-weather-card-weather-animation canvas')))
        .toBeGreaterThan(0)
    })
  }

  test('shows stars instead of the sun at night', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ cardConfig: 'weather_animation: true', weather: { state: 'sunny' } })
    const canvas = clockWeatherCard.locator('clock-weather-card-weather-animation canvas')
    // The sun's glow covers most of the card; stars are a few dots.
    await expect.poll(() => paintedPixels(canvas))
      .toBeGreaterThan(10_000)

    await setupCard({ cardConfig: 'weather_animation: true', weather: { state: 'sunny' }, sun: { state: 'below_horizon' } })

    await expect.poll(() => paintedPixels(canvas))
      .toBeLessThan(2_000)
    await expect.poll(() => paintedPixels(canvas))
      .toBeGreaterThan(0)
  })

  // Alpha of the canvas at a point given in fractions of the card.
  const alphaAt = (canvas: Locator, x: number, y: number): Promise<number> => canvas.evaluate((el: HTMLCanvasElement, [x, y]) =>
    el.getContext('2d')!.getImageData(Math.round(x * el.width), Math.round(y * el.height), 1, 1).data[3], [x, y])

  for (const state of ['sunny', 'partlycloudy']) {
    test(`lets the sun shine in from outside the top left corner when ${state}`, async ({ setupCard, clockWeatherCard }) => {
      await setupCard({ cardConfig: 'weather_animation: true', weather: { state } })
      const canvas = clockWeatherCard.locator('clock-weather-card-weather-animation canvas')

      await expect.poll(() => alphaAt(canvas, 0.01, 0.01))
        .toBeGreaterThan(20)
      // The light fades out towards the farthest corner.
      expect(await alphaAt(canvas, 0.99, 0.99))
        .toBeLessThan(5)
    })
  }

  test('lets the rays reach the bottom of a card with a forecast list', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ cardConfig: 'weather_animation: true', weather: { state: 'sunny' } })
    const canvas = clockWeatherCard.locator('clock-weather-card-weather-animation canvas')
    await expect(clockWeatherCard.locator('clock-weather-card-forecast-list'))
      .toBeVisible()

    // Some ray crosses the bottom row of the card.
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => {
      const { data } = el.getContext('2d')!.getImageData(0, el.height - 4, el.width, 1)
      let max = 0
      for (let i = 3; i < data.length; i += 4) max = Math.max(max, data[i])
      return max
    }))
      .toBeGreaterThan(0)
  })

  test('stops for a state without an animation', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ cardConfig: 'weather_animation: true', weather: { state: 'rainy' } })
    await expect(clockWeatherCard.locator('clock-weather-card-weather-animation'))
      .toHaveCount(1)

    await setupCard({ cardConfig: 'weather_animation: true', weather: { state: 'exceptional' } })

    await expect(clockWeatherCard.locator('clock-weather-card-header'))
      .toBeVisible()
    await expect(clockWeatherCard.locator('clock-weather-card-weather-animation'))
      .toHaveCount(0)
  })

  test('turns on at runtime when the config changes (no reload)', async ({ setupCard, clockWeatherCard }) => {
    await setupCard({ weather: { state: 'rainy' } })
    await expect(clockWeatherCard.locator('clock-weather-card-header'))
      .toBeVisible()
    await expect(clockWeatherCard.locator('clock-weather-card-weather-animation'))
      .toHaveCount(0)

    await setupCard({ cardConfig: 'weather_animation: true', weather: { state: 'rainy' } })

    await expect.poll(() => paintedPixels(clockWeatherCard.locator('clock-weather-card-weather-animation canvas')))
      .toBeGreaterThan(0)
  })

  test('rejects a non-boolean value', async ({ setupCard, cardErrorMessage }) => {
    await setupCard({ cardConfig: 'weather_animation: yess' })

    await cardErrorMessage()
      .toContain('Config option "weather_animation" has invalid value "yess", expected true or false')
  })

  test.describe('with reduced motion', () => {
    test.use({ freshPage: true })

    test('hides the animation', async ({ page, setupCard, clockWeatherCard }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await setupCard({ cardConfig: 'weather_animation: true', weather: { state: 'rainy' } })

      await expect(clockWeatherCard.locator('clock-weather-card-weather-animation'))
        .toBeHidden()
    })
  })
})
