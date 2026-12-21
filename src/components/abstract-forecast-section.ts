import '@/components/clock-weather-card-divider'
import '@/components/clock-weather-card-error'

import { consume } from '@lit/context'
import type { HomeAssistant } from 'custom-card-helpers'
import type { HassEntityState } from 'home-assistant-js-websocket/dist/types.js'
import type { PropertyValues, TemplateResult } from 'lit'
import { html } from 'lit'
import { property, state } from 'lit/decorators.js'
import { DateTime } from 'luxon'

import AbstractClockWeatherCardComponent from '@/components/abstract-clock-weather-card-components'
import { configContext, hassContext } from '@/context'
import forecastSubscriptionService from '@/service/forecast-subscription-service'
import hassService from '@/service/hass-service'
import logger from '@/service/logger'
import translationsService from '@/service/translations-service'
import type { ForecastType, ResolvedConfig, SectionForecastType, WeatherForecast } from '@/types'
import { forecastAttributeNotFound, forecastNotSupported } from '@/utils/errors'
import { mergeHourly, mergeTwiceDaily } from '@/utils/forecast-aggregation'
import { minuteChanged } from '@/utils/luxon'
import { convertTemperature } from '@/utils/temperature'

export interface ForecastRow {
  forecast: WeatherForecast
  at: DateTime
  isCurrent: boolean
  label: string
  isNight: boolean
}

abstract class AbstractForecastSection extends AbstractClockWeatherCardComponent {
  @consume({ context: hassContext, subscribe: true }) @state() protected hass!: HomeAssistant
  @consume({ context: configContext, subscribe: true }) @state() protected config!: ResolvedConfig
  // Forecast rows only change per minute, so per-second clock ticks must not recompute them.
  @property({ attribute: false, hasChanged: minuteChanged }) public currentDate!: DateTime
  @state() protected forecasts: WeatherForecast[] = []
  // Reflected so e2e tests can wait for the first forecast payload.
  @property({ type: Boolean, reflect: true, attribute: 'data-loaded' }) private _loaded = false

  private unsubscribe: (() => void) | null = null
  private subscribedKey: string | null = null
  private failedEntityState: HassEntityState | null = null

  protected abstract resolveForecastType(): SectionForecastType
  protected abstract resolveEntityId(): string
  protected abstract renderForecast(entityId: string, forecastType: SectionForecastType): TemplateResult
  protected abstract renderSkeleton(): TemplateResult
  protected abstract requiredAttribute(): string | null

  public render(): TemplateResult {
    const entityId = this.resolveEntityId()
    const forecastType = this.resolveForecastType()
    if (!this._sourceForecastType(entityId, forecastType)) {
      return this._renderWarning(forecastNotSupported(entityId, forecastType))
    }
    if (!this._loaded) return this.renderSkeleton()
    const attribute = this.requiredAttribute()
    if (attribute !== null && this.forecasts.length > 0 && !this.forecasts.some(forecast => attribute in forecast)) {
      return this._renderWarning(forecastAttributeNotFound(entityId, attribute))
    }
    return this.renderForecast(entityId, forecastType)
  }

  public connectedCallback(): void {
    super.connectedCallback()
    this._syncSubscription()
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback()
    this._unsubscribe()
  }

  public willUpdate(changed: PropertyValues): void {
    if (changed.has('config') || changed.has('hass')) {
      this._syncSubscription()
    }
  }

  /** Hourly: the entry at or before now ("Now") plus upcoming hours. Daily: today ("Today") onwards. Temperatures are in the configured unit. */
  protected visibleRows(count: number, timePattern: string, labelToday = true): ForecastRow[] {
    const now = this.currentDate
    const { locale, timeZone, sun_entity, temperatureUnit } = this.config
    const sourceUnit = hassService.getEntityAttributeString(this.hass, this.resolveEntityId(), 'temperature_unit')
    const convert = (t: number): number => convertTemperature(t, sourceUnit, temperatureUnit)
    const timed = this.forecasts.map(forecast => ({
      forecast: Object.fromEntries(Object.entries(forecast)
        .map(([key, value]) => [key, typeof value === 'number' && (key === 'templow' || hassService.isWeatherTemperatureAttribute(key)) ? convert(value) : value])) as unknown as WeatherForecast,
      // Some integrations send local times without an offset, which Luxon would otherwise read in the browser's zone.
      at: DateTime.fromISO(forecast.datetime, { zone: timeZone })
        .setLocale(locale),
    }))
    const warnIfNoRows = (rowCount: number): void => {
      if (rowCount > 0 || timed.length === 0) return
      logger.warn(`No current or upcoming ${this.resolveForecastType()} forecast entries for "${this.resolveEntityId()}"`)
    }

    if (this.resolveForecastType() === 'hourly') {
      const firstFutureIdx = timed.findIndex(({ at }) => at > now)
      if (firstFutureIdx === -1) {
        warnIfNoRows(0)
        return []
      }
      const start = Math.max(0, firstFutureIdx - 1)
      const nowLabel = translationsService.t(locale, 'misc.now')
      return timed.slice(start, start + count)
        .map(({ forecast, at }) => {
          const isCurrent = at <= now
          return {
            forecast,
            at,
            isCurrent,
            label: isCurrent ? nowLabel : at.toFormat(timePattern),
            // The "Now" entry may have started before sunrise/sunset, so it follows the live sun state like the header.
            isNight: hassService.isNight(this.hass, sun_entity, isCurrent ? undefined : at),
          }
        })
    }

    const todayIso = now.toISODate()!
    const todayLabel = translationsService.t(locale, 'misc.today')
    const upcoming = timed.filter(({ at }) => at.toISODate()! >= todayIso)
    warnIfNoRows(upcoming.length)
    return upcoming
      .slice(0, count)
      .map(({ forecast, at }) => {
        const isCurrent = at.toISODate() === todayIso
        return {
          forecast,
          at,
          isCurrent,
          label: isCurrent && labelToday ? todayLabel : at.toFormat('ccc'),
          // A daily entry's `datetime` is only a day marker, so day/night can't be derived from it.
          isNight: isCurrent && hassService.isNight(this.hass, sun_entity),
        }
      })
  }

  protected forecastAttributeUnit(attribute: string): string | null {
    return hassService.isWeatherTemperatureAttribute(attribute)
      ? this.config.temperatureUnit
      : hassService.getForecastAttributeUnit(this.hass, this.resolveEntityId(), attribute)
  }

  private _renderWarning(error: Error): TemplateResult {
    return html`
      <clock-weather-card-divider></clock-weather-card-divider>
      <clock-weather-card-error severity="warning" .message=${error.message}></clock-weather-card-error>
    `
  }

  private _syncSubscription(): void {
    // An update already queued when the card swaps to its error view still runs after disconnect.
    if (!this.isConnected || !this.hass || !this.config) return
    const entityId = this.resolveEntityId()
    const forecastType = this.resolveForecastType()
    const sourceType = this._sourceForecastType(entityId, forecastType)

    if (!sourceType) {
      logger.debug(`"${entityId}" does not support ${forecastType} forecasts, skipping subscription`)
      if (this.unsubscribe) {
        this._unsubscribe()
        this.forecasts = []
      }
      this._loaded = true
      return
    }

    const { timeZone } = this.config
    // Hourly entries are grouped into days in the configured time zone, so a zone change must re-aggregate them.
    const key = `${entityId}|${sourceType}|${timeZone}`
    // A failed subscription is retried once the entity's state changes, e.g. when its integration finished loading.
    if (this.unsubscribe && this.subscribedKey === key && (!this.failedEntityState || this.failedEntityState === this.hass.states[entityId])) return

    this._unsubscribe()
    this.forecasts = []
    this._loaded = false
    this.unsubscribe = forecastSubscriptionService.subscribe(this.hass, entityId, sourceType, received => {
      const forecasts = received && this._toSectionForecasts(received, sourceType, forecastType, timeZone)
      if (forecasts) logger.debug(`Received ${forecasts.length} ${forecastType} forecast entries`, entityId)
      else this.failedEntityState = this.hass.states[entityId]
      forecasts?.filter(f => typeof f.temperature !== 'number' || typeof f.condition !== 'string')
        .forEach(f => logger.warn(`${forecastType} forecast entry of "${entityId}" at ${f.datetime} has no temperature or condition`))
      this.forecasts = forecasts ?? []
      this._loaded = true
    })
    this.subscribedKey = key
  }

  // Some providers offer no daily forecast, but a twice-daily or hourly one that merges into it.
  private _sourceForecastType(entityId: string, forecastType: SectionForecastType): ForecastType | null {
    if (hassService.supportsForecast(this.hass, entityId, forecastType)) return forecastType
    if (forecastType !== 'daily') return null
    return (['twice_daily', 'hourly'] as const).find(type => hassService.supportsForecast(this.hass, entityId, type)) ?? null
  }

  private _toSectionForecasts(received: WeatherForecast[], sourceType: ForecastType, forecastType: SectionForecastType, timeZone: string): WeatherForecast[] {
    if (sourceType === forecastType) return received
    if (sourceType === 'twice_daily') return mergeTwiceDaily(received, timeZone)
    return mergeHourly(received, timeZone)
  }

  private _unsubscribe(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    this.subscribedKey = null
    this.failedEntityState = null
  }
}

export default AbstractForecastSection
