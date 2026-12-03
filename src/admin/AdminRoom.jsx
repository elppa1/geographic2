import {
  useEffect,
  useMemo,
  useState,
} from 'react'

import {
  CITIES,
} from '../cities/index.js'

import {
  addNewReviewItem,
  applyNewsItemUpdate,
  createAdminId,
  downloadHistoricMigrationSnapshot,
  getHistoricCategories,
  getHistoricIssues,
  getHistoricItems,
  getHistoricLayers,
  initializeHistoricAdminPersistence,
  refreshHistoricAdminPersistence,
  getNewsItems,
  rejectStoredExcludedTorontoFireRecords,
  getNewsReviewItems,
  getNewItems,
  getNewReviewItems,
  markScraperRecordProcessed,
  saveHistoricCategories,
  saveHistoricIssues,
  saveHistoricItems,
  saveHistoricLayers,
  saveNewsItems,
  saveNewsReviewItems,
  saveNewItems,
  saveNewReviewItems,
} from './adminStore.js'

import {
  hydrateAdminStoresFromPostgres,
} from './adminStoreMirror.js'

import {
  hasCityScraper,
  runCityScraper,
} from '../scrapers/index.js'

import LocationSearch from './LocationSearch.jsx'
import TtcRouteStopSearch from './TtcRouteStopSearch.jsx'
import AdminPinMap from './AdminPinMap.jsx'
import HistoricPreviewMap from './HistoricPreviewMap.jsx'

import {
  searchLocation,
} from './locationSearchUtils.js'

import {
  HISTORIC_PIN_ICON_CATEGORIES,
  HISTORIC_PIN_ICONS,
  getHistoricPinIcon,
} from '../historicPinIcons.js'

import {
  getNewsExpiresAt,
  getNewsSourceTimestamp,
  getNewsTimeRemainingMs,
} from '../newsPolicy.js'

import { isExcludedTorontoFireCall } from '../fireCallFilter.js'

import './AdminRoom.css'


// ============================================================
// TPS NEWSROOM
// ============================================================

const TPS_NEWSROOM_ENDPOINT =
  '/api/geographic/toronto/police/incoming'


const TPS_NEWSROOM_POLL_MS =
  30 * 1000


// Toronto's official live NEWS sources (Fire + TTC)
// are pulled automatically while Admin Room is open.
const TORONTO_OFFICIAL_NEWS_POLL_MS =
  2 * 60 * 1000


const PERSISTENT_NEWSROOM_PENDING_ENDPOINT =
  '/api/geographic/toronto/newsroom/pending'


const PERSISTENT_NEWSROOM_SYNC_ENDPOINT =
  '/api/geographic/toronto/newsroom/sync'


const PERSISTENT_NEWSROOM_ACK_ENDPOINT =
  '/api/geographic/toronto/newsroom/ack'


const PERSISTENT_NEWSROOM_LOG_ENDPOINT =
  '/api/geographic/toronto/newsroom/log'


const PUBLISHED_NEWS_ENDPOINT =
  '/api/geographic/toronto/news/published'


const PUBLISHED_NEWS_UPSERT_ENDPOINT =
  '/api/geographic/toronto/newsroom/published/upsert'


const PUBLISHED_NEWS_ARCHIVE_ENDPOINT =
  '/api/geographic/toronto/newsroom/published/archive'


const LEGACY_PUBLISHED_NEW_ENDPOINT =
  '/api/geographic/toronto/new/published'


const PUBLISHED_NEW_BUSINESS_ENDPOINT =
  '/api/geographic/toronto/new/business/published'


const PUBLISHED_NEW_BUSINESS_UPSERT_ENDPOINT =
  '/api/geographic/toronto/new/business/published/upsert'


const PUBLISHED_NEW_BUSINESS_ARCHIVE_ENDPOINT =
  '/api/geographic/toronto/new/business/published/archive'


const PUBLISHED_NEW_EVENTS_ENDPOINT =
  '/api/geographic/toronto/new/events/published'


const PUBLISHED_NEW_EVENTS_UPSERT_ENDPOINT =
  '/api/geographic/toronto/new/events/published/upsert'


const PUBLISHED_NEW_EVENTS_ARCHIVE_ENDPOINT =
  '/api/geographic/toronto/new/events/published/archive'


const TORONTO_NEW_SERVER_MIGRATION_KEY =
  'elppa-geographic-toronto-new-server-migrated-v1'


const PUBLISHED_NEW_PULL_MS =
  15 * 1000


const FARMERS_MARKETS_INCOMING_ENDPOINT =
  '/api/geographic/toronto/new/community/farmers-markets/incoming'


const FARMERS_MARKETS_REJECT_ENDPOINT =
  '/api/geographic/toronto/new/community/farmers-markets/reject'


const FARMERS_MARKETS_ADMIN_POLL_MS =
  30 * 60 * 1000


const PERSISTENT_NEWSROOM_PULL_MS =
  15 * 1000


const TPS_NEWSROOM_PROCESSED_KEY =
  'elppa-geographic-tps-newsroom-processed-v1'


const HISTORIC_LAST_BATCH_STORAGE_KEY =
  'elppa-geographic-historic-last-batch-v1'


function readHistoricLastBatchIds(
  cityKey
) {
  try {
    const raw =
      window.localStorage.getItem(
        HISTORIC_LAST_BATCH_STORAGE_KEY
      )


    if (
      !raw
    ) {
      return []
    }


    const parsed =
      JSON.parse(
        raw
      )


    const ids =
      parsed &&
      typeof parsed ===
        'object' &&
      !Array.isArray(
        parsed
      )
        ? parsed[
            cityKey
          ]
        : []


    return Array.isArray(
      ids
    )
      ? ids
          .map(
            (id) =>
              String(
                id ||
                ''
              )
                .trim()
          )
          .filter(
            Boolean
          )
      : []
  }
  catch (
    error
  ) {
    console.warn(
      'HISTORIC LAST BATCH READ FAILED:',
      error
    )


    return []
  }
}


function writeHistoricLastBatchIds(
  cityKey,
  ids
) {
  try {
    const raw =
      window.localStorage.getItem(
        HISTORIC_LAST_BATCH_STORAGE_KEY
      )


    let parsed =
      {}


    if (
      raw
    ) {
      try {
        const existing =
          JSON.parse(
            raw
          )


        if (
          existing &&
          typeof existing ===
            'object' &&
          !Array.isArray(
            existing
          )
        ) {
          parsed =
            existing
        }
      }
      catch {
        parsed =
          {}
      }
    }


    const nextIds =
      Array.isArray(
        ids
      )
        ? ids
            .map(
              (id) =>
                String(
                  id ||
                  ''
                )
                  .trim()
            )
            .filter(
              Boolean
            )
        : []


    window.localStorage.setItem(
      HISTORIC_LAST_BATCH_STORAGE_KEY,
      JSON.stringify({
        ...parsed,
        [cityKey]:
          nextIds,
      })
    )
  }
  catch (
    error
  ) {
    console.warn(
      'HISTORIC LAST BATCH WRITE FAILED:',
      error
    )
  }
}



// TPS-only gallery: show every official image and never silently hide failures.
function TpsNewsroomPhotoGallery({ record, fallbackUrls = [] }) {
  const [discovered, setDiscovered] = useState([])
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    const sourceUrl = normalizeSourceUrl(record?.sourceUrl || record?.tpsReleaseUrl || '')
    if (!sourceUrl || !/^https:\/\/(www\.)?tps\.ca\/media-centre\/news-releases\/\d{4,8}/i.test(sourceUrl)) return
    let cancelled = false
    setLoading(true)
    fetch('/api/geographic/toronto/police/photos?sourceUrl=' + encodeURIComponent(sourceUrl))
      .then((response) => { if (!response.ok) throw new Error('TPS photo lookup failed'); return response.json() })
      .then((data) => { if (!cancelled) setDiscovered(Array.isArray(data.photos) ? data.photos : []) })
      .catch(() => { if (!cancelled) setDiscovered([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [record?.sourceUrl, record?.tpsReleaseUrl])
  const urls = [...new Set([
    ...(Array.isArray(record?.imageUrls) ? record.imageUrls : []),
    record?.imageUrl,
    ...fallbackUrls,
    ...discovered,
  ].map(normalizeSourceUrl).filter((url) => /^https:\/\//i.test(url)))].slice(0, 12)
  const [current, setCurrent] = useState(0)
  const [failed, setFailed] = useState({})
  if (!urls.length) return (
    <div className="admin-record-meta" style={{ margin: '12px 0' }}>
      {loading ? 'TPS PHOTOS · Loading official photographs…' : 'TPS PHOTOS · No photo available from this release. Open the official source to review.'}
    </div>
  )
  const index = Math.min(current, urls.length - 1)
  const url = urls[index]
  const proxy = (src) => {
    try {
      const parsed = new URL(src)
      return ['www.tps.ca', 'tps.ca'].includes(parsed.hostname)
        ? '/api/geographic/toronto/police/photo?url=' + encodeURIComponent(src)
        : src
    } catch { return src }
  }
  return (
    <div style={{ margin: '12px 0', maxWidth: 520 }}>
      <div className="admin-record-meta">TPS PHOTOS · {index + 1} OF {urls.length}</div>
      {failed[url] ? (
        <div role="alert" style={{ border: '1px solid #a55', padding: 12 }}>
          Photo could not be loaded. <a href={url} target="_blank" rel="noopener noreferrer">Open original image</a>
          <button type="button" onClick={() => setFailed((prev) => { const next = { ...prev }; delete next[url]; return next })}>Retry</button>
        </div>
      ) : (
        <a href={url} target="_blank" rel="noopener noreferrer" title="View full-size Toronto Police photo">
          <img key={url} src={proxy(url)} alt={'Toronto Police release image ' + (index + 1)}
            loading="lazy" referrerPolicy="no-referrer"
            onError={() => setFailed((prev) => ({ ...prev, [url]: true }))}
            style={{ width: '100%', maxHeight: 350, objectFit: 'contain', display: 'block', borderRadius: 4 }} />
        </a>
      )}
      {urls.length > 1 && (
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 8 }}>
          {urls.map((src, i) => (
            <button key={src} type="button" onClick={() => setCurrent(i)}
              aria-label={'Show police photo ' + (i + 1)}
              style={{ padding: 4, border: i === index ? '2px solid currentColor' : '1px solid #aaa', background: 'transparent', cursor: 'pointer' }}>
              <img src={proxy(src)} alt={'Photo ' + (i + 1)} loading="lazy" referrerPolicy="no-referrer"
                style={{ width: 64, height: 58, objectFit: 'contain' }} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function isTpsNewsroomRecord(
  record
) {
  const source =
    String(
      record?.source ||
      record?.scraperSource ||
      ''
    )
      .toLowerCase()


  return (
    record?.origin ===
      'tps-email' ||
    record?.newsroomSource ===
      'tps-email' ||
    source.includes(
      'toronto police'
    )
  )
}


function formatRemainingNewsTime(
  record
) {
  const remaining =
    getNewsTimeRemainingMs(
      record
    )


  if (
    remaining ===
      null
  ) {
    return ''
  }


  if (
    remaining <=
      0
  ) {
    return 'EXPIRED'
  }


  const totalMinutes =
    Math.ceil(
      remaining /
      60000
    )


  if (
    totalMinutes <
      60
  ) {
    return (
      `${totalMinutes}m left`
    )
  }


  const hours =
    Math.floor(
      totalMinutes /
      60
    )


  const minutes =
    totalMinutes %
      60


  if (
    hours <
      24
  ) {
    return (
      `${hours}h` +
      (
        minutes
          ? ` ${minutes}m`
          : ''
      ) +
      ' left'
    )
  }


  const days =
    Math.floor(
      hours /
      24
    )


  const leftoverHours =
    hours %
      24


  return (
    `${days}d` +
    (
      leftoverHours
        ? ` ${leftoverHours}h`
        : ''
    ) +
    ' left'
  )
}


function normalizeTpsIdentityPart(
  value
) {
  return String(
    value ||
    ''
  )
    .trim()
    .toLowerCase()
}


function getTpsIncidentIdentity(
  record
) {
  return (
    normalizeTpsIdentityPart(
      record?.externalId
    ) ||
    normalizeTpsIdentityPart(
      record?.caseNumber
    ) ||
    normalizeTpsIdentityPart(
      record?.incidentNumber
    ) ||
    normalizeTpsIdentityPart(
      record?.goNumber
    )
  )
}


function getTpsCaseIdentity(
  record
) {
  return normalizeTpsIdentityPart(
    record?.caseNumber ||
    record?.policeCaseNumber ||
    record?.goNumber ||
    ''
  )
    .replace(
      /[^a-z0-9]/g,
      ''
    )
}


function sameTpsCase(
  a,
  b
) {
  const aCase =
    getTpsCaseIdentity(
      a
    )


  const bCase =
    getTpsCaseIdentity(
      b
    )


  return Boolean(
    aCase &&
    bCase &&
    aCase ===
      bCase
  )
}


// Matching a TPS CASE is not proof that two bulletins are the same
// RELEASE. A later arrest bulletin uses the same case identity as WANTED.
// Require both an official broadcast timestamp and a matching headline.
// If either is missing, do not automatically acknowledge the release.
// A TPS email's publishedAt may be the Gmail receipt timestamp, not the
// official release date. Never automatically discard, acknowledge, or
// supersede a distinct bulletin based on inferred email chronology.
function tpsOfficialReleaseDateMs(record) {
  const value = String(record?.tpsBroadcastAt || '').trim()
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : NaN
}

function sameTpsRelease(a, b) {
  if (!sameTpsCase(a, b)) return false

  const aTime = tpsOfficialReleaseDateMs(a)
  const bTime = tpsOfficialReleaseDateMs(b)
  if (!Number.isFinite(aTime) || !Number.isFinite(bTime) || aTime !== bTime) {
    return false
  }

  const aHeadline = normalizeTpsIdentityPart(a?.tpsReleaseTitle || a?.title)
  const bHeadline = normalizeTpsIdentityPart(b?.tpsReleaseTitle || b?.title)
  return Boolean(aHeadline && bHeadline && aHeadline === bHeadline)
}


function sameTpsIncident(
  a,
  b
) {
  const aIdentity =
    getTpsIncidentIdentity(
      a
    )


  const bIdentity =
    getTpsIncidentIdentity(
      b
    )


  if (
    aIdentity &&
    bIdentity
  ) {
    return (
      aIdentity ===
      bIdentity
    )
  }


  return false
}


function getTpsSourceSnapshot(
  record
) {
  return {
    category:
      record?.category ??
      null,

    title:
      record?.title ??
      null,

    description:
      record?.description ??
      null,

    location:
      record?.location ??
      null,

    intersection:
      record?.intersection ??
      null,

    sourceUrl:
      record?.sourceUrl ??
      null,

    imageUrl:
      record?.imageUrl ??
      null,
  }
}


function getTpsRecordVersion(
  record
) {
  const snapshot = {
    ...getTpsSourceSnapshot(record),
    // A new official bulletin for the same case can share most content.
    // Do not mistake it for an already-approved older release.
    ...(record?.tpsBroadcastAt ? { tpsBroadcastAt: record.tpsBroadcastAt } : {}),
    ...(record?.tpsReleaseTitle ? { tpsReleaseTitle: record.tpsReleaseTitle } : {}),
  }


  const normalized =
    Object.keys(
      snapshot
    )
      .sort()
      .reduce(
        (
          next,
          key
        ) => {
          next[
            key
          ] =
            normalizeTpsIdentityPart(
              snapshot[
                key
              ]
            )


          return next
        },
        {}
      )


  return JSON.stringify(
    normalized
  )
}


function getTpsProcessedVersionKey(
  record
) {
  const identity =
    normalizeTpsIdentityPart(
      record?.resolutionNoticeExternalId
    ) ||
    getTpsIncidentIdentity(
      record
    )


  const version =
    getTpsRecordVersion(
      record
    )


  if (
    !identity ||
    !version
  ) {
    return ''
  }


  return (
    identity +
    '::' +
    version
  )
}


function getProcessedTpsVersions() {
  try {
    const raw =
      window.localStorage.getItem(
        TPS_NEWSROOM_PROCESSED_KEY
      )


    if (
      !raw
    ) {
      return {}
    }


    const parsed =
      JSON.parse(
        raw
      )


    if (
      !parsed ||
      typeof parsed !==
        'object' ||
      Array.isArray(
        parsed
      )
    ) {
      return {}
    }


    return parsed
  }
  catch (
    error
  ) {
    console.warn(
      'TPS NEWSROOM PROCESSED READ FAILED:',
      error
    )


    return {}
  }
}


function hasProcessedTpsVersion(
  record
) {
  const key =
    getTpsProcessedVersionKey(
      record
    )


  if (
    !key
  ) {
    return false
  }


  return Boolean(
    getProcessedTpsVersions()[
      key
    ]
  )
}


function hasRejectedUnpublishedTpsIncident(record) {
  // A rejection applies to one official RELEASE, not every future update
  // that reuses the same TPS case number / externalId.
  const key = getTpsProcessedVersionKey(record)
  if (!key) return false
  return getProcessedTpsVersions()[key]?.status === 'new-rejected'
}


function markTpsVersionProcessed(
  record,
  status
) {
  const key =
    getTpsProcessedVersionKey(
      record
    )


  if (
    !key
  ) {
    return
  }


  const existing =
    getProcessedTpsVersions()


  const next = {
    ...existing,

    [key]: {
      status,

      at:
        new Date()
          .toISOString(),
    },
  }


  const entries =
    Object.entries(
      next
    )
      .sort(
        (
          a,
          b
        ) => {
          const aTime =
            new Date(
              a[1]?.at ||
              0
            )
              .getTime()


          const bTime =
            new Date(
              b[1]?.at ||
              0
            )
              .getTime()


          return (
            bTime -
            aTime
          )
        }
      )
      .slice(
        0,
        500
      )


  try {
    window.localStorage.setItem(
      TPS_NEWSROOM_PROCESSED_KEY,
      JSON.stringify(
        Object.fromEntries(
          entries
        )
      )
    )
  }
  catch (
    error
  ) {
    console.warn(
      'TPS NEWSROOM PROCESSED WRITE FAILED:',
      error
    )
  }
}


function isUsableCoordinate(
  value
) {
  if (
    value ===
      null ||
    value ===
      undefined ||
    value ===
      ''
  ) {
    return false
  }


  return Number.isFinite(
    Number(
      value
    )
  )
}


function hasRecordCoordinates(
  record
) {
  return (
    isUsableCoordinate(
      record?.longitude
    ) &&
    isUsableCoordinate(
      record?.latitude
    )
  )
}


// ============================================================
// DATE INPUT
// ============================================================
//
// TPS records keep their precise ISO broadcast timestamp.
// HTML date inputs only accept YYYY-MM-DD, so format the value
// for display without overwriting the stored timestamp.
//
// ============================================================

function toTorontoDateInputValue(
  value
) {
  const text =
    String(
      value ||
      ''
    )
      .trim()


  if (
    /^\d{4}-\d{2}-\d{2}$/.test(
      text
    )
  ) {
    return text
  }


  if (
    !text
  ) {
    return ''
  }


  const date =
    new Date(
      text
    )


  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return ''
  }


  const parts =
    new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone:
          'America/Toronto',

        year:
          'numeric',

        month:
          '2-digit',

        day:
          '2-digit',
      }
    )
      .formatToParts(
        date
      )


  const values =
    Object.fromEntries(
      parts
        .filter(
          (part) =>
            part.type !==
            'literal'
        )
        .map(
          (part) => [
            part.type,
            part.value,
          ]
        )
    )


  if (
    !values.year ||
    !values.month ||
    !values.day
  ) {
    return ''
  }


  return (
    values.year +
    '-' +
    values.month +
    '-' +
    values.day
  )
}


// ============================================================
// TORONTO DATE + TIME INPUT
// ============================================================

function getTorontoUtcOffsetMinutes(
  date
) {
  const parts =
    new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone:
          'America/Toronto',

        timeZoneName:
          'shortOffset',

        hour:
          '2-digit',

        hourCycle:
          'h23',
      }
    )
      .formatToParts(
        date
      )


  const zone =
    parts.find(
      (part) =>
        part.type ===
        'timeZoneName'
    )?.value ||
    ''


  const match =
    zone.match(
      /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/
    )


  if (
    !match
  ) {
    return 0
  }


  const sign =
    match[1] ===
      '-'
      ? -1
      : 1


  return (
    sign *
    (
      Number(
        match[2]
      ) *
        60 +
      Number(
        match[3] ||
        0
      )
    )
  )
}


function torontoDateTimeInputToIso(
  value
) {
  const text =
    String(
      value ||
      ''
    )
      .trim()


  const match =
    text.match(
      /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
    )


  if (
    !match
  ) {
    return text
  }


  const utcGuess =
    new Date(
      Date.UTC(
        Number(
          match[1]
        ),
        Number(
          match[2]
        ) -
          1,
        Number(
          match[3]
        ),
        Number(
          match[4]
        ),
        Number(
          match[5]
        )
      )
    )


  let offsetMinutes =
    getTorontoUtcOffsetMinutes(
      utcGuess
    )


  let instant =
    new Date(
      utcGuess.getTime() -
      offsetMinutes *
        60 *
        1000
    )


  const correctedOffsetMinutes =
    getTorontoUtcOffsetMinutes(
      instant
    )


  if (
    correctedOffsetMinutes !==
      offsetMinutes
  ) {
    offsetMinutes =
      correctedOffsetMinutes

    instant =
      new Date(
        utcGuess.getTime() -
        offsetMinutes *
          60 *
          1000
      )
  }


  return instant.toISOString()
}


function toTorontoDateTimeInputValue(
  value
) {
  const text =
    String(
      value ||
      ''
    )
      .trim()


  if (
    !text
  ) {
    return ''
  }


  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(
      text
    )
  ) {
    return text
  }


  if (
    /^\d{4}-\d{2}-\d{2}$/.test(
      text
    )
  ) {
    return (
      text +
      'T23:59'
    )
  }


  const date =
    new Date(
      text
    )


  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return ''
  }


  const parts =
    new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone:
          'America/Toronto',

        year:
          'numeric',

        month:
          '2-digit',

        day:
          '2-digit',

        hour:
          '2-digit',

        minute:
          '2-digit',

        hourCycle:
          'h23',
      }
    )
      .formatToParts(
        date
      )


  const values =
    Object.fromEntries(
      parts
        .filter(
          (part) =>
            part.type !==
            'literal'
        )
        .map(
          (part) => [
            part.type,
            part.value,
          ]
        )
    )


  if (
    !values.year ||
    !values.month ||
    !values.day ||
    !values.hour ||
    !values.minute
  ) {
    return ''
  }


  return (
    values.year +
    '-' +
    values.month +
    '-' +
    values.day +
    'T' +
    values.hour +
    ':' +
    values.minute
  )
}


// ============================================================
// NEWS DATE DISPLAY
// ============================================================

function formatTorontoNewsTimestamp(
  value
) {
  if (
    !value
  ) {
    return ''
  }


  const date =
    new Date(
      value
    )


  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return String(
      value
    )
  }


  const parts =
    new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone:
          'America/Toronto',

        year:
          'numeric',

        month:
          'short',

        day:
          'numeric',

        hour:
          'numeric',

        minute:
          '2-digit',

        hour12:
          true,
      }
    )
      .formatToParts(
        date
      )


  const values =
    Object.fromEntries(
      parts
        .filter(
          (part) =>
            part.type !==
            'literal'
        )
        .map(
          (part) => [
            part.type,
            part.value,
          ]
        )
    )


  const dateLabel =
    (
      `${values.month || ''} ` +
      `${values.day || ''}, ` +
      `${values.year || ''}`
    )
      .trim()


  const hour =
    Number(
      values.hour
    )


  const minute =
    Number(
      values.minute
    )


  // The webhook uses local midnight when a TPS release has a date
  // but no reliable broadcast time. Do not present that as a real
  // 12:00 AM publication time.
  if (
    hour ===
      12 &&
    minute ===
      0 &&
    String(
      values.dayPeriod ||
      ''
    )
      .toUpperCase() ===
      'AM'
  ) {
    return dateLabel
      .toUpperCase()
  }


  return (
    (
      `${values.month || ''} ` +
      `${values.day || ''}` +
      ' · ' +
      `${values.hour || ''}:` +
      `${values.minute || '00'} ` +
      `${values.dayPeriod || ''}`
    )
      .trim()
      .toUpperCase()
  )
}


// ============================================================
// BASE RECORD
// ============================================================

const BASE_RECORD = {
  id:
    '',

  city:
    '',

  title:
    '',

  description:
    '',

  location:
    '',

  intersection:
    '',

  longitude:
    null,

  latitude:
    null,

  pinPositionMode:
    'auto',

  searchedLongitude:
    null,

  searchedLatitude:
    null,

  source:
    '',

  sourceUrl:
    '',

  imageUrl:
    '',

  active:
    true,
}


// ============================================================
// EMPTY TYPES
// ============================================================

const EMPTY_NEWS = {
  ...BASE_RECORD,

  type:
    'news',

  category:
    'city',

  publishedAt:
    '',

  expiresAt:
    '',

  ttcRemoveAt:
    '',

  ttcRouteEnabled:
    false,

  ttcRouteStops:
    [],
}


const EMPTY_NEW = {
  ...BASE_RECORD,

  type:
    'new',

  category:
    'store',

  expiresAt:
    '',

  status:
    'proposed',

  cuisine:
    '',

  topEats:
    false,

  michelinDistinction:
    'selected',

  businessIcon:
    '',

  eventPinIcon:
    '',

  businessUrl:
    '',

  leadStatus:
    '',

  announcedAt:
    '',

  expectedAt:
    '',

  eventDate:
    '',

  startTime:
    '',

  endTime:
    '',

  venue:
    '',
}


const NEW_BUSINESS_CATEGORIES = [
  'store',
  'restaurant',
  'business',
]


const NEW_COMMUNITY_CATEGORIES = [
  'community',
  'community-place',
  'library',
  'community-centre',
  'gallery',
  'cinema',
  'rink',
  'pool',
  'market',
  'park',
  'public-space',
]


const NEW_BUSINESS_ICON_OPTIONS = [
  {
    value:
      'restaurant',

    label:
      '🍽️ RESTAURANT / GENERAL',
  },
  {
    value:
      'pizza',

    label:
      '🍕 PIZZA',
  },
  {
    value:
      'burgers',

    label:
      '🍔 BURGERS',
  },
  {
    value:
      'sandwiches',

    label:
      '🥪 SANDWICHES / DELI',
  },
  {
    value:
      'hot-dogs',

    label:
      '🌭 HOT DOGS',
  },
  {
    value:
      'fried-chicken',

    label:
      '🍗 FRIED CHICKEN',
  },
  {
    value:
      'bbq',

    label:
      '🍖 BBQ / SMOKEHOUSE',
  },
  {
    value:
      'steakhouse',

    label:
      '🥩 STEAKHOUSE',
  },
  {
    value:
      'sushi-japanese',

    label:
      '🍣 SUSHI / JAPANESE',
  },
  {
    value:
      'noodles',

    label:
      '🍜 NOODLES / RAMEN / PHO',
  },
  {
    value:
      'dumplings',

    label:
      '🥟 DUMPLINGS',
  },
  {
    value:
      'chinese',

    label:
      '🥡 CHINESE / TAKEOUT',
  },
  {
    value:
      'korean',

    label:
      '🍲 KOREAN',
  },
  {
    value:
      'thai-southeast-asian',

    label:
      '🌶️ THAI / SOUTHEAST ASIAN',
  },
  {
    value:
      'indian-south-asian',

    label:
      '🍛 INDIAN / SOUTH ASIAN',
  },
  {
    value:
      'middle-eastern',

    label:
      '🥙 MIDDLE EASTERN / SHAWARMA',
  },
  {
    value:
      'mediterranean',

    label:
      '🫒 MEDITERRANEAN',
  },
  {
    value:
      'caribbean',

    label:
      '🌴 CARIBBEAN',
  },
  {
    value:
      'mexican',

    label:
      '🌮 MEXICAN / TACOS',
  },
  {
    value:
      'italian-pasta',

    label:
      '🍝 ITALIAN / PASTA',
  },
  {
    value:
      'breakfast-brunch',

    label:
      '🍳 BREAKFAST / BRUNCH',
  },
  {
    value:
      'bakery',

    label:
      '🥐 BAKERY',
  },
  {
    value:
      'bagels',

    label:
      '🥯 BAGELS',
  },
  {
    value:
      'cafe',

    label:
      '☕ CAFÉ / COFFEE',
  },
  {
    value:
      'bubble-tea',

    label:
      '🧋 BUBBLE TEA',
  },
  {
    value:
      'ice-cream',

    label:
      '🍦 ICE CREAM / GELATO',
  },
  {
    value:
      'dessert',

    label:
      '🍰 DESSERT / CAKES',
  },
  {
    value:
      'donuts',

    label:
      '🍩 DONUTS',
  },
  {
    value:
      'seafood',

    label:
      '🦞 SEAFOOD',
  },
  {
    value:
      'salads-healthy',

    label:
      '🥗 SALADS / HEALTHY',
  },
  {
    value:
      'vegan-vegetarian',

    label:
      '🌱 VEGAN / VEGETARIAN',
  },
  {
    value:
      'bar-pub',

    label:
      '🍺 BAR / PUB',
  },
  {
    value:
      'cocktail-bar',

    label:
      '🍸 COCKTAIL BAR',
  },
  {
    value:
      'wine-bar',

    label:
      '🍷 WINE BAR',
  },
]

const NEW_COMMUNITY_PIN_ICON_OPTIONS = [
  {
    value:
      'community',

    label:
      '📍 COMMUNITY / GENERAL',
  },
  {
    value:
      'library',

    label:
      '📚 LIBRARY',
  },
  {
    value:
      'community-centre',

    label:
      '🏛️ COMMUNITY CENTRE',
  },
  {
    value:
      'gallery',

    label:
      '🖼️ GALLERY',
  },
  {
    value:
      'cinema',

    label:
      '🎬 CINEMA',
  },
  {
    value:
      'rink',

    label:
      '⛸️ RINK',
  },
  {
    value:
      'pool',

    label:
      '🏊 POOL',
  },
  {
    value:
      'market',

    label:
      '🧺 MARKET',
  },
  {
    value:
      'park',

    label:
      '🌳 PARK',
  },
  {
    value:
      'public-space',

    label:
      '🌐 PUBLIC SPACE',
  },
]


function getNewServerSubtype(
  record
) {
  const explicitType =
    String(
      record?.newType ||
      ''
    )
      .trim()
      .toLowerCase()


  const category =
    String(
      record?.category ||
      ''
    )
      .trim()
      .toLowerCase()


  if (
    [
      'development',
      'sports',
      'real-estate',
    ].includes(
      explicitType
    )
  ) {
    return ''
  }


  if (
    explicitType ===
      'business' ||
    NEW_BUSINESS_CATEGORIES.includes(
      category
    )
  ) {
    return 'business'
  }


  // COMMUNITY uses the existing /new/events server store internally.
  // Category decides whether an item is a place, so legacy event pins do
  // not become Community pins.
  if (
    NEW_COMMUNITY_CATEGORIES.includes(
      category
    )
  ) {
    return 'events'
  }


  return ''
}


function newRecordIdentity(
  record
) {
  const externalId =
    String(
      record?.externalId ||
      ''
    )
      .trim()


  if (
    externalId
  ) {
    return (
      'external:' +
      externalId
    )
  }


  const id =
    String(
      record?.id ||
      ''
    )
      .trim()


  if (
    id
  ) {
    return (
      'id:' +
      id
    )
  }


  return ''
}


function mergePublishedNewRecords(
  localRecords,
  serverRecords
) {
  const merged =
    new Map()


  for (
    const record
    of (
      Array.isArray(
        localRecords
      )
        ? localRecords
        : []
    )
  ) {
    const key =
      newRecordIdentity(
        record
      )


    if (
      key
    ) {
      merged.set(
        key,
        record
      )
    }
  }


  for (
    const record
    of (
      Array.isArray(
        serverRecords
      )
        ? serverRecords
        : []
    )
  ) {
    const key =
      newRecordIdentity(
        record
      )


    if (
      !key
    ) {
      continue
    }


    const local =
      merged.get(
        key
      )


    if (
      local?.serverSyncPending ===
        true
    ) {
      continue
    }


    merged.set(
      key,
      local
        ? {
            ...local,
            ...record,
          }
        : record
    )
  }


  return Array.from(
    merged.values()
  )
}


function torontoNewMigrationComplete() {
  try {
    return (
      window.localStorage.getItem(
        TORONTO_NEW_SERVER_MIGRATION_KEY
      ) ===
      'true'
    )
  }
  catch {
    return false
  }
}


function markTorontoNewMigrationComplete() {
  try {
    window.localStorage.setItem(
      TORONTO_NEW_SERVER_MIGRATION_KEY,
      'true'
    )
  }
  catch {
    // Server persistence still works even if this browser cannot
    // remember that the one-time migration has completed.
  }
}


const DEFAULT_HISTORIC_ISSUE_SECTIONS = [
  {
    id:
      'murder',

    title:
      'MURDER',
  },
  {
    id:
      'mystery',

    title:
      'MYSTERY',
  },
  {
    id:
      'missing',

    title:
      'MISSING',
  },
]


function makeDefaultHistoricIssue() {
  return {
    id:
      'historic-issue-001',

    city:
      'toronto',

    number:
      '001',

    title:
      'MURDER. MYSTERY. MISSING.',

    subtitle:
      'A TORONTO HALLOWEEN SPECIAL',

    description:
      '',

    sections:
      DEFAULT_HISTORIC_ISSUE_SECTIONS.map(
        (section) => ({
          ...section,
        })
      ),

    coverImageUrl:
      '',

    publicationDate:
      '',

    status:
      'draft',

    createdAt:
      new Date()
        .toISOString(),

    updatedAt:
      '',
  }
}


function makeHistoricIssueDraft(
  cityKey
) {
  return {
    id:
      '',

    city:
      cityKey,

    number:
      '',

    title:
      '',

    subtitle:
      '',

    description:
      '',

    sections:
      [],

    coverImageUrl:
      '',

    publicationDate:
      '',

    status:
      'draft',

    createdAt:
      '',

    updatedAt:
      '',
  }
}


function normalizeHistoricIssueSections(
  sections
) {
  const source =
    Array.isArray(
      sections
    )
      ? sections
      : []


  const seen =
    new Set()


  return source
    .map(
      (
        section
      ) => {
        if (
          typeof section ===
            'string'
        ) {
          const id =
            section
              .trim()
              .toLowerCase()
              .replace(
                /[^a-z0-9]+/g,
                '-'
              )
              .replace(
                /^-+|-+$/g,
                ''
              )


          return {
            id,

            title:
              section.trim(),
          }
        }


        return {
          id:
            String(
              section?.id ||
              ''
            )
              .trim(),

          title:
            String(
              section?.title ||
              section?.label ||
              ''
            )
              .trim(),
        }
      }
    )
    .filter(
      (
        section
      ) => {
        if (
          !section.id ||
          !section.title ||
          seen.has(
            section.id
          )
        ) {
          return false
        }


        seen.add(
          section.id
        )


        return true
      }
    )
}


function formatHistoricSectionFallbackTitle(
  value
) {
  return String(
    value ||
    ''
  )
    .replace(
      /-/g,
      ' '
    )
    .trim()
    .toUpperCase()
}


function getHistoricIssueSections({
  issue,
  records =
    [],
}) {
  const storedSections =
    normalizeHistoricIssueSections(
      issue?.sections
    )


  if (
    storedSections.length >
      0
  ) {
    return storedSections
  }


  const recordSections =
    Array.from(
      new Set(
        (
          Array.isArray(
            records
          )
            ? records
            : []
        )
          .map(
            (
              record
            ) =>
              String(
                record?.issueSection ||
                ''
              )
                .trim()
          )
          .filter(
            Boolean
          )
      )
    )
      .map(
        (
          id
        ) => ({
          id,

          title:
            formatHistoricSectionFallbackTitle(
              id
            ),
        })
      )


  if (
    recordSections.length >
      0
  ) {
    return recordSections
  }


  if (
    issue?.id ===
      'historic-issue-001' ||
    String(
      issue?.number ||
      ''
    ) ===
      '001'
  ) {
    return DEFAULT_HISTORIC_ISSUE_SECTIONS.map(
      (section) => ({
        ...section,
      })
    )
  }


  return []
}


function createHistoricIssueSectionId({
  title,
  sections,
}) {
  const base =
    String(
      title ||
      'section'
    )
      .trim()
      .toLowerCase()
      .replace(
        /[^a-z0-9]+/g,
        '-'
      )
      .replace(
        /^-+|-+$/g,
        ''
      ) ||
    'section'


  const used =
    new Set(
      normalizeHistoricIssueSections(
        sections
      )
        .map(
          (section) =>
            section.id
        )
    )


  if (
    !used.has(
      base
    )
  ) {
    return base
  }


  let suffix =
    2


  while (
    used.has(
      `${base}-${suffix}`
    )
  ) {
    suffix +=
      1
  }


  return `${base}-${suffix}`
}


function getNextHistoricIssueNumber({
  issues,
  cityKey,
}) {
  const numbers =
    (
      Array.isArray(
        issues
      )
        ? issues
        : []
    )
      .filter(
        (issue) =>
          belongsToCity(
            issue,
            cityKey
          )
      )
      .map(
        (issue) =>
          Number.parseInt(
            String(
              issue?.number ||
              ''
            ),
            10
          )
      )
      .filter(
        Number.isFinite
      )


  const nextNumber =
    numbers.length >
      0
      ? Math.max(
          ...numbers
        ) +
        1
      : 1


  return String(
    nextNumber
  )
    .padStart(
      3,
      '0'
    )
}


const EMPTY_HISTORIC = {
  ...BASE_RECORD,

  type:
    'historic',

  category:
    'place',

  historicCategoryId:
    '',

  historicLayerId:
    '',

  additionalHistoricLayerIds:
    [],

  issueIds:
    [],

  issueSection:
    '',

  editorialStatus:
    'researching',

  pinIcon:
    'map-pin',

  year:
    '',

  timeMode:
    'event',

  startYear:
    '',

  endYear:
    '',

  layerPlacementMode:
    'auto',

  layerOverrideType:
    '',

  layerOverrideYear:
    '',
}


// ============================================================
// DATE
// ============================================================

function today() {
  return new Date()
    .toISOString()
    .slice(
      0,
      10
    )
}


function getRecordReviewDate(
  record,
  tab
) {
  if (
    tab ===
      'news'
  ) {
    const action =
      getNewsroomAction(
        record
      )


    if (
      action ===
        'resolve'
    ) {
      return (
        record.resolutionDetectedAt ||
        record.resolvedAt ||
        record.sourceUpdatedAt ||
        record.publishedAt ||
        record.receivedAt ||
        ''
      )
    }


    if (
      action ===
        'update'
    ) {
      return (
        record.sourceUpdatedAt ||
        record.updatedAt ||
        record.publishedAt ||
        record.receivedAt ||
        ''
      )
    }


    return (
      record.publishedAt ||
      record.firstSeenAt ||
      record.receivedAt ||
      ''
    )
  }


  return (
    record.announcedAt ||
    record.updatedAt ||
    record.receivedAt ||
    ''
  )
}


function getPublishedActivityTimestamp(
  record,
  tab
) {
  if (
    tab ===
      'historic'
  ) {
    return 0
  }


  const value =
    tab ===
      'news'
      ? (
          record.sourceUpdatedAt ||
          record.updatedAt ||
          record.publishedAt ||
          record.firstSeenAt ||
          record.createdAt ||
          ''
        )
      : (
          record.updatedAt ||
          record.announcedAt ||
          record.publishedAt ||
          record.createdAt ||
          ''
        )


  return (
    getDateTimestamp(
      value
    ) ||
    0
  )
}


function getDateTimestamp(
  value
) {
  if (
    !value
  ) {
    return null
  }


  const date =
    new Date(
      value
    )


  const timestamp =
    date.getTime()


  if (
    Number.isNaN(
      timestamp
    )
  ) {
    return null
  }


  return timestamp
}


function startOfTodayTimestamp() {
  const date =
    new Date()


  date.setHours(
    0,
    0,
    0,
    0
  )


  return date.getTime()
}


function reviewRecordMatchesRange({
  record,
  tab,
  range,
}) {
  if (
    range ===
    'all'
  ) {
    return true
  }


  const value =
    getRecordReviewDate(
      record,
      tab
    )


  const timestamp =
    getDateTimestamp(
      value
    )


  if (
    timestamp ===
    null
  ) {
    return false
  }


  const days =
    Number(
      range
    )


  if (
    !Number.isFinite(
      days
    )
  ) {
    return true
  }


  const cutoff =
    startOfTodayTimestamp() -
    (
      (
        days -
        1
      ) *
      24 *
      60 *
      60 *
      1000
    )


  return (
    timestamp >=
    cutoff
  )
}


// ============================================================
// NEW TYPE FILTER
// ============================================================

function newRecordMatchesType(
  record,
  filter
) {
  const category =
    String(
      record?.category ||
      ''
    )
      .trim()
      .toLowerCase()


  const explicitType =
    String(
      record?.newType ||
      ''
    )
      .trim()
      .toLowerCase()


  const retiredType =
    [
      'development',
      'sports',
      'real-estate',
    ].includes(
      explicitType
    )


  const isBusiness =
    !retiredType &&
    (
      explicitType ===
        'business' ||
      NEW_BUSINESS_CATEGORIES.includes(
        category
      )
    )


  const isCommunity =
    !retiredType &&
    NEW_COMMUNITY_CATEGORIES.includes(
      category
    )


  if (
    filter ===
      'all'
  ) {
    return (
      isBusiness ||
      isCommunity
    )
  }


  if (filter === 'top-eats') return record?.topEats === true

  if (
    filter ===
      'business'
  ) {
    return isBusiness && record?.topEats !== true
  }


  if (
    filter ===
      'community'
  ) {
    return isCommunity
  }


  return false
}


// ============================================================
// NEW STATUS FILTER
// ============================================================

function newRecordMatchesStatus(
  record,
  filter
) {
  if (
    filter ===
    'all'
  ) {
    return true
  }


  const status =
    String(
      record.status ||
      'proposed'
    )
      .toLowerCase()


  return (
    status ===
    filter
  )
}


// ============================================================
// OFFICIAL NEWSROOM SOURCE
// ============================================================

function getNewsroomSourceKey(
  record
) {
  const source =
    String(
      record?.source ||
      record?.scraperSource ||
      record?.newsroomSource ||
      record?.origin ||
      ''
    )
      .toLowerCase()


  if (
    isTpsNewsroomRecord(
      record
    ) ||
    source.includes(
      'toronto police'
    ) ||
    source.includes(
      'tps'
    )
  ) {
    return 'police'
  }


  if (
    record?.category ===
      'fire' ||
    source.includes(
      'fire services'
    ) ||
    source.includes(
      'toronto fire'
    )
  ) {
    return 'fire'
  }


  if (
    record?.category ===
      'ttc' ||
    source.includes(
      'transit commission'
    ) ||
    source.includes(
      'ttc'
    )
  ) {
    return 'transit'
  }


  return 'other'
}


function getNewsroomSourceLabel(
  record
) {
  const sourceKey =
    getNewsroomSourceKey(
      record
    )


  if (
    sourceKey ===
      'police'
  ) {
    return 'POLICE'
  }


  if (
    sourceKey ===
      'fire'
  ) {
    return 'FIRE'
  }


  if (
    sourceKey ===
      'transit'
  ) {
    return 'TRANSIT'
  }


  return 'OTHER'
}


function getNewsroomSourceIcon(
  record
) {
  const sourceKey =
    getNewsroomSourceKey(
      record
    )


  if (
    sourceKey ===
      'police'
  ) {
    return '🚔'
  }


  if (
    sourceKey ===
      'fire'
  ) {
    return '🚒'
  }


  if (
    sourceKey ===
      'transit'
  ) {
    return '🚌'
  }


  return '•'
}


// ============================================================
// TORONTO FIRE CAD DISPLAY TRANSLATION
// ============================================================
//
// Keep the stored Toronto Fire record untouched. Admin Room only
// translates the raw CAD summary into plain language for display.
//
// ============================================================

const TORONTO_FIRE_ALARM_LABELS = {
  0:
    'Initial response',

  1:
    'Support fire response',

  2:
    '10–14 emergency vehicles',

  3:
    '15–18 emergency vehicles',

  4:
    '19–22 emergency vehicles',

  5:
    '23–28 emergency vehicles',

  6:
    '29–32 emergency vehicles',
}


const TORONTO_FIRE_UNIT_LABELS = [
  [
    'CMD',
    'Command Vehicle',
    'Command Vehicles',
  ],

  [
    'TRS',
    'Trench Rescue Support',
    'Trench Rescue Support units',
  ],

  [
    'Box',
    'Canteen Vehicle',
    'Canteen Vehicles',
  ],

  [
    'Sup',
    'Canteen Vehicle',
    'Canteen Vehicles',
  ],

  [
    'HR',
    'Highrise',
    'Highrise units',
  ],

  [
    'HZ',
    'HazMat',
    'HazMat units',
  ],

  [
    'FB',
    'Fireboat',
    'Fireboats',
  ],

  [
    'LA',
    'Air Light',
    'Air Light units',
  ],

  [
    'WT',
    'Water Tanker',
    'Water Tankers',
  ],

  [
    'HS',
    'Haz Support',
    'Haz Support units',
  ],

  [
    'DE',
    'Decon',
    'Decon units',
  ],

  [
    'MP',
    'Mini Pumper',
    'Mini Pumpers',
  ],

  [
    'FI',
    'Fire Investigator',
    'Fire Investigators',
  ],

  [
    'PL',
    'Platform',
    'Platforms',
  ],

  [
    'P',
    'Pumper',
    'Pumpers',
  ],

  [
    'R',
    'Rescue',
    'Rescue units',
  ],

  [
    'A',
    'Aerial',
    'Aerials',
  ],

  [
    'T',
    'Tower',
    'Towers',
  ],

  [
    'S',
    'Squad',
    'Squads',
  ],

  [
    'C',
    'Chief',
    'Chiefs',
  ],
]


function formatTorontoFireDispatchClock(
  value
) {
  const text =
    String(
      value ||
      ''
    )
      .trim()


  if (
    !text
  ) {
    return ''
  }


  // Toronto Fire CAD timestamps are Toronto wall-clock values.
  // Accept both the ISO-like form and the comma-separated live-feed form
  // without letting the browser shift the time by the UTC offset.
  const localCadMatch =
    text.match(
      /^\d{4}-\d{2}-\d{2}(?:T|,\s*)(\d{1,2}):(\d{2})(?::\d{2})?$/
    )


  if (
    localCadMatch
  ) {
    const hour24 =
      Number(
        localCadMatch[1]
      )


    const minute =
      localCadMatch[2]


    const period =
      hour24 >=
        12
        ? 'PM'
        : 'AM'


    const hour12 =
      hour24 %
        12 ||
      12


    return (
      `${hour12}:${minute} ${period}`
    )
  }


  const date =
    new Date(
      text
    )


  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return text
  }


  return date.toLocaleTimeString(
    'en-CA',
    {
      timeZone:
        'America/Toronto',

      hour:
        'numeric',

      minute:
        '2-digit',

      hour12:
        true,
    }
  )
    .toUpperCase()
}


function getTorontoFireUnitType(
  value
) {
  const code =
    String(
      value ||
      ''
    )
      .trim()


  if (
    !code
  ) {
    return null
  }


  const unitMatch =
    TORONTO_FIRE_UNIT_LABELS.find(
      ([
        prefix,
      ]) =>
        code
          .toLowerCase()
          .startsWith(
            prefix.toLowerCase()
          )
    )


  if (
    !unitMatch
  ) {
    return {
      label:
        'Other unit',

      pluralLabel:
        'Other units',
    }
  }


  return {
    label:
      unitMatch[1],

    pluralLabel:
      unitMatch[2] ||
      `${unitMatch[1]}s`,
  }
}


function formatTorontoFireUnits(
  value
) {
  const units =
    String(
      value ||
      ''
    )
      .split(
        /\s*,\s*/
      )
      .map(
        getTorontoFireUnitType
      )
      .filter(
        Boolean
      )


  if (
    units.length ===
      0
  ) {
    return ''
  }


  const groups =
    new Map()


  units.forEach(
    (
      unit,
      index
    ) => {
      const existing =
        groups.get(
          unit.label
        )


      if (
        existing
      ) {
        existing.count +=
          1

        return
      }


      groups.set(
        unit.label,
        {
          count:
            1,

          label:
            unit.label,

          pluralLabel:
            unit.pluralLabel,

          firstIndex:
            index,
        }
      )
    }
  )


  return Array.from(
    groups.values()
  )
    .sort(
      (
        a,
        b
      ) =>
        b.count -
          a.count ||
        a.firstIndex -
          b.firstIndex
    )
    .map(
      (
        group
      ) =>
        (
          `${group.count} ` +
          (
            group.count ===
              1
              ? group.label
              : group.pluralLabel
          )
        )
    )
    .join(
      ', '
    )
}


function getAdminDisplayDescription(
  record
) {
  const description =
    String(
      record?.description ||
      ''
    )
      .trim()


  if (
    !description ||
    getNewsroomSourceKey(
      record
    ) !==
      'fire'
  ) {
    return description
  }


  // Some Fire records arrive with the dispatch time and unit list in the
  // same comma-separated chunk. Normalize that display copy only.
  const normalizedDescription =
    description.replace(
      /,\s*Units?\s+dispatched\s+/gi,
      ' · Units '
    )


  const parts =
    normalizedDescription
      .split(
        /\s*·\s*/
      )
      .map(
        (part) =>
          part.trim()
      )
      .filter(
        Boolean
      )


  if (
    parts.length ===
      0
  ) {
    return description
  }


  let translatedAny =
    false


  const translated =
    parts.map(
      (part) => {
        const dispatchMatch =
          part.match(
            /^Dispatch\s+(.+)$/i
          )


        if (
          dispatchMatch
        ) {
          translatedAny =
            true


          return (
            'Dispatched ' +
            formatTorontoFireDispatchClock(
              dispatchMatch[1]
            )
          )
        }


        const alarmMatch =
          part.match(
            /^Alarm\s+(\d+)$/i
          )


        if (
          alarmMatch
        ) {
          translatedAny =
            true


          const alarmLevel =
            Number(
              alarmMatch[1]
            )


          const alarmLabel =
            TORONTO_FIRE_ALARM_LABELS[
              alarmLevel
            ]


          return (
            alarmLabel
              ? (
                  `Alarm ${alarmLevel} — ` +
                  alarmLabel
                )
              : `Alarm ${alarmLevel}`
          )
        }


        const areaMatch =
          part.match(
            /^Area\s+(.+)$/i
          )


        if (
          areaMatch
        ) {
          translatedAny =
            true


          return (
            'Nearest fire station ' +
            areaMatch[1]
          )
        }


        const unitsMatch =
          part.match(
            /^Units?\s+(?:dispatched\s+)?(.+)$/i
          )


        if (
          unitsMatch
        ) {
          const unitsLabel =
            formatTorontoFireUnits(
              unitsMatch[1]
            )


          if (
            unitsLabel
          ) {
            translatedAny =
              true


            return (
              'Units: ' +
              unitsLabel
            )
          }
        }


        const incidentMatch =
          part.match(
            /^Incident\s+(.+)$/i
          )


        if (
          incidentMatch
        ) {
          translatedAny =
            true


          return (
            'Incident ' +
            incidentMatch[1]
          )
        }


        return part
      }
    )


  return (
    translatedAny
      ? translated.join(
          ' · '
        )
      : description
  )
}


function newsroomRecordMatchesSource(
  record,
  filter
) {
  if (
    filter ===
      'all'
  ) {
    return true
  }


  return (
    getNewsroomSourceKey(
      record
    ) ===
    filter
  )
}


function newsroomRecordMatchesAction(
  record,
  filter
) {
  if (
    filter ===
      'all'
  ) {
    return true
  }


  return (
    getNewsroomAction(
      record
    ) ===
    filter
  )
}


// ============================================================
// REVIEW SOURCE LABEL
// ============================================================

function getReviewSourceLabel(
  record
) {
  const officialSource =
    getNewsroomSourceKey(
      record
    )


  if (
    officialSource !==
      'other'
  ) {
    return getNewsroomSourceLabel(
      record
    )
  }


  const source =
    String(
      record.source ||
      record.scraperSource ||
      ''
    )
      .toLowerCase()


  if (
    source.includes(
      'blogto'
    )
  ) {
    return 'BLOGTO'
  }


  if (
    source.includes(
      'toronto'
    ) ||
    source.includes(
      'public notice'
    )
  ) {
    return 'CITY'
  }


  if (
    record.source
  ) {
    return String(
      record.source
    )
      .toUpperCase()
  }


  return 'SOURCE'
}


// ============================================================
// NOWSERVING RESTAURANT LEAD
// ============================================================

function isNowServingLead(
  record
) {
  const source =
    String(
      record?.source ||
      record?.scraperSource ||
      record?.leadSource ||
      ''
    )
      .trim()
      .toLowerCase()


  return (
    record?.type ===
      'new' &&
    (
      source.includes(
        'nowserving'
      ) ||
      record?.leadSource ===
        'nowserving'
    )
  )
}


// ============================================================
// NEWSROOM ACTION
// ============================================================

function getNewsroomAction(
  record
) {
  const action =
    String(
      record?.newsroomAction ||
      ''
    )
      .trim()
      .toLowerCase()


  if (
    action ===
      'resolve'
  ) {
    return 'resolve'
  }


  if (
    action ===
      'update'
  ) {
    // Normalize legacy pending TPS UPDATE cards into the regular NEW
    // review interface. Their server queue IDs remain intact for auditing.
    return isTpsNewsroomRecord(record) &&
      record?.policeRemovalAcknowledgement !== true
      ? 'new'
      : 'update'
  }


  return 'new'
}


// The persistent newsroom is authoritative for pending official TTC cards.
// An acknowledged/expired TTC card must not be resurrected from this
// browser's cached review list after the next successful server pull.
// Police, Fire, and non-official editorial cards remain unchanged.
function officialPendingTtcReviewKey(record) {
  const externalId = String(record?.externalId || '').trim().toLowerCase()
  if (!externalId.startsWith('ttc-alert-') || getNewsroomSourceKey(record) !== 'transit') {
    return ''
  }
  return externalId + '|' + getNewsroomAction(record)
}

function keepOnlyServerPendingTtcReviews(localReviews, serverPendingReviews) {
  const pendingKeys = new Set(
    serverPendingReviews.map(officialPendingTtcReviewKey).filter(Boolean)
  )

  return localReviews.filter((record) => {
    const key = officialPendingTtcReviewKey(record)
    return !key || pendingKeys.has(key)
  })
}


function getNewsroomActionLabel(
  record
) {
  const action =
    getNewsroomAction(
      record
    )


  if (
    action ===
      'resolve'
  ) {
    return 'RESOLVE'
  }


  if (
    action ===
      'update'
  ) {
    return 'UPDATE'
  }


  return 'NEW'
}


function getNewsroomApproveLabel(
  record
) {
  const action =
    getNewsroomAction(
      record
    )


  // TPS ordinary updates REQUIRE approval and replace the old public
  // release. TTC/Fire update and official RESOLVE acknowledgements retain
  // their original acknowledgement-only workflow.
  if (action === 'update' && isTpsNewsroomRecord(record)) {
    return 'APPROVE UPDATE'
  }
  if (
    action ===
      'resolve' ||
    action ===
      'update'
  ) {
    return 'ACKNOWLEDGE'
  }


  return 'APPROVE'
}


// ============================================================
// NEWSROOM CHANGES
// ============================================================

const NEWSROOM_COMPARE_FIELDS = [
  'category',
  'title',
  'description',
  'location',
  'intersection',
  'sourceUrl',
  'imageUrl',
  'ttcEffect',
  'ttcCause',
  'ttcRoutes',
  'alarmLevel',
  'area',
  'dispatchedUnits',
]


function normalizeNewsroomComparable(
  value
) {
  if (
    Array.isArray(
      value
    )
  ) {
    return value
      .map(
        (
          item
        ) =>
          String(
            item ??
            ''
          )
            .trim()
      )
      .sort()
      .join(
        ' | '
      )
  }


  return String(
    value ??
    ''
  )
    .replace(
      /\s+/g,
      ' '
    )
    .trim()
}


function getNewsroomChangedFields(
  currentRecord,
  incomingRecord
) {
  if (
    !currentRecord ||
    !incomingRecord
  ) {
    return []
  }


  return NEWSROOM_COMPARE_FIELDS
    .filter(
      (
        field
      ) =>
        normalizeNewsroomComparable(
          currentRecord[
            field
          ]
        ) !==
        normalizeNewsroomComparable(
          incomingRecord[
            field
          ]
        )
    )
}


function buildNewsroomSourceSnapshot(
  record
) {
  const snapshot =
    {}


  NEWSROOM_COMPARE_FIELDS
    .forEach(
      (
        field
      ) => {
        snapshot[
          field
        ] =
          record?.[
            field
          ] ??
          null
      }
    )


  return snapshot
}


function getNewsroomSourceFingerprint(
  record
) {
  const snapshot =
    buildNewsroomSourceSnapshot(
      record
    )


  const normalized =
    Object.keys(
      snapshot
    )
      .sort()
      .reduce(
        (
          next,
          key
        ) => {
          next[
            key
          ] =
            normalizeNewsroomComparable(
              snapshot[
                key
              ]
            )


          return next
        },
        {}
      )


  return JSON.stringify(
    normalized
  )
}


function getOfficialSourceChanges(
  publishedRecord,
  incomingRecord
) {
  if (
    !publishedRecord ||
    !incomingRecord
  ) {
    return []
  }


  if (
    !publishedRecord.sourceSnapshot
  ) {
    return []
  }


  return getNewsroomChangedFields(
    publishedRecord.sourceSnapshot,
    incomingRecord
  )
}


function stampIncomingOfficialRecord({
  incomingRecord,
  previousRecord =
    null,
  meaningfulChange =
    false,
}) {
  const now =
    new Date()
      .toISOString()


  const firstSeenAt =
    previousRecord?.firstSeenAt ||
    incomingRecord?.firstSeenAt ||
    now


  return {
    ...incomingRecord,

    firstSeenAt,

    lastSeenAt:
      now,

    lastCheckedAt:
      now,

    sourceUpdatedAt:
      meaningfulChange
        ? now
        : (
            previousRecord?.sourceUpdatedAt ||
            incomingRecord?.sourceUpdatedAt ||
            firstSeenAt
          ),

    sourceSnapshot:
      buildNewsroomSourceSnapshot(
        incomingRecord
      ),

    sourceFingerprint:
      getNewsroomSourceFingerprint(
        incomingRecord
      ),
  }
}


function formatNewsroomFieldLabel(
  field
) {
  const labels = {
    category:
      'CATEGORY',

    title:
      'TITLE',

    description:
      'DESCRIPTION',

    location:
      'LOCATION',

    intersection:
      'INTERSECTION',

    sourceUrl:
      'SOURCE',

    imageUrl:
      'IMAGE',

    ttcEffect:
      'SERVICE STATUS',

    ttcCause:
      'CAUSE',

    ttcRoutes:
      'ROUTES',

    alarmLevel:
      'ALARM LEVEL',

    area:
      'AREA',

    dispatchedUnits:
      'UNITS',
  }


  return (
    labels[
      field
    ] ||
    String(
      field ||
      ''
    )
      .replace(
        /([a-z])([A-Z])/g,
        '$1 $2'
      )
      .toUpperCase()
  )
}


function getNewsroomDisplayRecord(
  record
) {
  const action =
    getNewsroomAction(
      record
    )


  if (
    action ===
      'resolve'
  ) {
    return (
      record.previousRecord ||
      record
    )
  }


  if (
    action ===
      'update'
  ) {
    return (
      record.incomingRecord ||
      record
    )
  }


  return record
}


// ============================================================
// DATE GROUPING
// ============================================================

function dateKey(
  value
) {
  const timestamp =
    getDateTimestamp(
      value
    )


  if (
    timestamp ===
    null
  ) {
    return 'undated'
  }


  const date =
    new Date(
      timestamp
    )


  const year =
    date.getFullYear()


  const month =
    String(
      date.getMonth() +
      1
    )
      .padStart(
        2,
        '0'
      )


  const day =
    String(
      date.getDate()
    )
      .padStart(
        2,
        '0'
      )


  return (
    `${year}-` +
    `${month}-` +
    `${day}`
  )
}


function formatReviewDateHeading(
  key
) {
  if (
    key ===
    'undated'
  ) {
    return 'DATE UNKNOWN'
  }


  const [
    year,
    month,
    day,
  ] =
    key
      .split('-')
      .map(
        Number
      )


  const date =
    new Date(
      year,
      month -
      1,
      day
    )


  const todayDate =
    new Date()


  todayDate.setHours(
    0,
    0,
    0,
    0
  )


  const yesterday =
    new Date(
      todayDate
    )


  yesterday.setDate(
    yesterday.getDate() -
    1
  )


  if (
    date.getTime() ===
    todayDate.getTime()
  ) {
    return 'TODAY'
  }


  if (
    date.getTime() ===
    yesterday.getTime()
  ) {
    return 'YESTERDAY'
  }


  return date
    .toLocaleDateString(
      'en-CA',
      {
        year:
          'numeric',

        month:
          'long',

        day:
          'numeric',
      }
    )
    .toUpperCase()
}


// ============================================================
// DRAFTS
// ============================================================

function makeNewsDraft(
  cityKey
) {
  return {
    ...EMPTY_NEWS,

    city:
      cityKey,

    publishedAt:
      today(),
  }
}


function makeNewDraft(
  cityKey
) {
  return {
    ...EMPTY_NEW,

    city:
      cityKey,

    announcedAt:
      today(),
  }
}


function makeHistoricDraft(
  cityKey
) {
  return {
    ...EMPTY_HISTORIC,

    city:
      cityKey,

    active:
      false,
  }
}


function makeDraft(
  tab,
  cityKey
) {
  if (
    tab ===
    'news'
  ) {
    return makeNewsDraft(
      cityKey
    )
  }


  if (
    tab ===
    'new'
  ) {
    return makeNewDraft(
      cityKey
    )
  }


  return makeHistoricDraft(
    cityKey
  )
}


// ============================================================
// LABEL
// ============================================================

function tabLabel(
  tab
) {
  if (
    tab ===
    'historic'
  ) {
    return 'HISTORIC'
  }


  return String(
    tab
  )
    .toUpperCase()
}


// ============================================================
// CITY HELPERS
// ============================================================

function belongsToCity(
  record,
  cityKey
) {
  const recordCity =
    record.city ||
    'toronto'


  return (
    recordCity ===
    cityKey
  )
}


function replaceCityRecords({
  allRecords,
  cityKey,
  nextCityRecords,
}) {
  const otherCities =
    allRecords.filter(
      (record) =>
        !belongsToCity(
          record,
          cityKey
        )
    )


  return [
    ...nextCityRecords,
    ...otherCities,
  ]
}


// ============================================================
// HISTORICAL LAYERS
// ============================================================

function getHistoricalLayers(
  city
) {
  if (
    !city
  ) {
    return []
  }


  const mapLayers =
    Object.entries(
      city.maps ||
      {}
    )
      .filter(
        ([
          ,
          item,
        ]) =>
          Boolean(
            item?.url
          )
      )
      .map(
        ([
          year,
          item,
        ]) => ({
          year:
            Number(
              year
            ),

          layerType:
            'map',

          label:
            `${year} · MAP`,

          item,
        })
      )


  const aerialLayers =
    Object.entries(
      city.aerials ||
      {}
    )
      .filter(
        ([
          ,
          item,
        ]) =>
          Boolean(
            item?.url
          )
      )
      .map(
        ([
          year,
          item,
        ]) => ({
          year:
            Number(
              year
            ),

          layerType:
            'aerial',

          label:
            `${year} · AERIAL`,

          item,
        })
      )


  return [
    ...mapLayers,
    ...aerialLayers,
  ]
    .filter(
      (layer) =>
        Number.isFinite(
          layer.year
        )
    )
    .sort(
      (
        a,
        b
      ) =>
        a.year -
        b.year
    )
}


// ============================================================
// HISTORIC YEAR
// ============================================================

function getHistoricAnchorYear(
  record
) {
  if (
    record.timeMode ===
      'range' ||
    record.timeMode ===
      'present'
  ) {
    return Number(
      record.startYear ||
      record.year ||
      0
    )
  }


  return Number(
    record.year ||
    record.startYear ||
    0
  )
}


// ============================================================
// CLOSEST HISTORICAL LAYER
// ============================================================

function getClosestHistoricalLayer({
  city,
  year,
}) {
  const numericYear =
    Number(
      year
    )


  if (
    !Number.isFinite(
      numericYear
    ) ||
    numericYear <=
      0
  ) {
    return null
  }


  const layers =
    getHistoricalLayers(
      city
    )


  if (
    layers.length ===
    0
  ) {
    return null
  }


  return layers.reduce(
    (
      closest,
      layer
    ) => {
      if (
        !closest
      ) {
        return layer
      }


      const currentDifference =
        Math.abs(
          layer.year -
          numericYear
        )


      const closestDifference =
        Math.abs(
          closest.year -
          numericYear
        )


      if (
        currentDifference <
        closestDifference
      ) {
        return layer
      }


      if (
        currentDifference ===
          closestDifference &&
        layer.year >
          closest.year
      ) {
        return layer
      }


      return closest
    },
    null
  )
}


// ============================================================
// AUTO HISTORIC LAYERS
// ============================================================

function getAutomaticHistoricLayers({
  city,
  record,
}) {
  const layers =
    getHistoricalLayers(
      city
    )


  if (
    layers.length ===
    0
  ) {
    return []
  }


  const timeMode =
    record.timeMode ||
    'event'


  if (
    timeMode ===
    'range'
  ) {
    const start =
      Number(
        record.startYear
      )


    const end =
      Number(
        record.endYear
      )


    if (
      !Number.isFinite(
        start
      ) ||
      !Number.isFinite(
        end
      )
    ) {
      return []
    }


    return layers.filter(
      (layer) =>
        layer.year >=
          start &&
        layer.year <=
          end
    )
  }


  if (
    timeMode ===
    'present'
  ) {
    const start =
      Number(
        record.startYear
      )


    if (
      !Number.isFinite(
        start
      )
    ) {
      return []
    }


    return layers.filter(
      (layer) =>
        layer.year >=
        start
    )
  }


  const closest =
    getClosestHistoricalLayer({
      city,

      year:
        record.year ||
        record.startYear,
    })


  return closest
    ? [
        closest,
      ]
    : []
}


// ============================================================
// HISTORIC PLACEMENT TEXT
// ============================================================

function getHistoricPlacementSummary({
  city,
  record,
}) {
  if (
    record.layerPlacementMode ===
    'manual'
  ) {
    const year =
      Number(
        record.layerOverrideYear
      )


    if (
      !Number.isFinite(
        year
      ) ||
      !record.layerOverrideType
    ) {
      return {
        title:
          'MANUAL',

        detail:
          'Choose a historical layer.',
      }
    }


    return {
      title:
        (
          `${year} · ` +
          `${record.layerOverrideType.toUpperCase()}`
        ),

      detail:
        'Manual override',
    }
  }


  const automaticLayers =
    getAutomaticHistoricLayers({
      city,
      record,
    })


  if (
    automaticLayers.length ===
    0
  ) {
    return {
      title:
        'AUTO',

      detail:
        'Enter the historical year first.',
    }
  }


  if (
    automaticLayers.length ===
    1
  ) {
    return {
      title:
        automaticLayers[0]
          .label,

      detail:
        'Closest available historical view',
    }
  }


  return {
    title:
      (
        `${automaticLayers.length} ` +
        'HISTORICAL VIEWS'
      ),

    detail:
      (
        `${automaticLayers[0].year}` +
        ' → ' +
        `${automaticLayers[
          automaticLayers.length -
          1
        ].year}`
      ),
  }
}


// ============================================================
// FARMERS MARKET SCHEDULE REVIEW
// ============================================================

function isFarmersMarketRecord(
  record
) {
  return (
    String(
      record?.communityType ||
      ''
    )
      .trim()
      .toLowerCase() ===
      'farmers-market'
  )
}


function getFarmersMarketMissingScheduleFields(
  record
) {
  if (
    !isFarmersMarketRecord(
      record
    )
  ) {
    return []
  }

  if (
    Array.isArray(
      record?.scheduleMissingFields
    )
  ) {
    return record.scheduleMissingFields
      .map(
        (value) =>
          String(
            value ||
            ''
          )
            .trim()
      )
      .filter(
        Boolean
      )
  }

  const missing =
    []

  const seasonType =
    String(
      record?.seasonType ||
      ''
    )
      .trim()
      .toLowerCase()

  if (
    seasonType !==
      'year-round'
  ) {
    if (
      !String(
        record?.seasonStart ||
        ''
      )
        .trim()
    ) {
      missing.push(
        'opening-date'
      )
    }

    if (
      !String(
        record?.seasonEnd ||
        ''
      )
        .trim()
    ) {
      missing.push(
        'closing-date'
      )
    }
  }

  if (
    !Array.isArray(
      record?.weekdays
    ) ||
    record.weekdays.length ===
      0
  ) {
    missing.push(
      'days-open'
    )
  }

  if (
    !String(
      record?.hoursText ||
      ''
    )
      .trim() &&
    !(
      String(
        record?.openTime ||
        ''
      )
        .trim() &&
      String(
        record?.closeTime ||
        ''
      )
        .trim()
    )
  ) {
    missing.push(
      'hours'
    )
  }

  return missing
}


function formatFarmersMarketDate(
  value
) {
  const text =
    String(
      value ||
      ''
    )
      .trim()

  if (
    !text
  ) {
    return ''
  }

  const date =
    new Date(
      /^\d{4}-\d{2}-\d{2}$/.test(
        text
      )
        ? `${text}T12:00:00`
        : text
    )

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return text.toUpperCase()
  }

  return date
    .toLocaleDateString(
      'en-CA',
      {
        year:
          'numeric',

        month:
          'short',

        day:
          'numeric',
      }
    )
    .toUpperCase()
}


function formatFarmersMarketMissingField(
  value
) {
  return String(
    value ||
    ''
  )
    .replace(
      /-/g,
      ' '
    )
    .toUpperCase()
}


// ============================================================
// NORMALIZE SOURCE URL
// ============================================================

function normalizeSourceUrl(
  value
) {
  const text =
    String(
      value ||
      ''
    )
      .trim()


  const markdownMatch =
    text.match(
      /^\[(https?:\/\/[^\]]+)\]\((https?:\/\/[^)]+)\)$/
    )


  if (
    markdownMatch
  ) {
    return (
      markdownMatch[2] ||
      markdownMatch[1]
    )
  }


  return text
}


// ============================================================
// ADMIN VIDEO PREVIEW
// ============================================================

function getVideoEmbedUrl(
  value
) {
  const href =
    normalizeSourceUrl(
      value
    )


  if (
    !href
  ) {
    return ''
  }


  try {
    const url =
      new URL(
        href
      )


    const host =
      url.hostname
        .toLowerCase()
        .replace(
          /^www\./,
          ''
        )


    let youtubeId =
      ''


    if (
      host ===
        'youtu.be'
    ) {
      youtubeId =
        url.pathname
          .split(
            '/'
          )
          .filter(
            Boolean
          )[0] ||
        ''
    }
    else if (
      host ===
        'youtube.com' ||
      host.endsWith(
        '.youtube.com'
      )
    ) {
      if (
        url.pathname ===
          '/watch'
      ) {
        youtubeId =
          url.searchParams.get(
            'v'
          ) ||
          ''
      }
      else {
        youtubeId =
          url.pathname.match(
            /^\/(?:embed|shorts|live)\/([^/?#]+)/
          )?.[1] ||
          ''
      }
    }


    if (
      youtubeId
    ) {
      return (
        'https://www.youtube.com/embed/' +
        encodeURIComponent(
          youtubeId
        )
      )
    }


    if (
      host ===
        'vimeo.com' ||
      host.endsWith(
        '.vimeo.com'
      )
    ) {
      const vimeoId =
        url.pathname
          .split(
            '/'
          )
          .filter(
            Boolean
          )
          .find(
            (part) =>
              /^\d+$/.test(
                part
              )
          ) ||
        ''


      if (
        vimeoId
      ) {
        return (
          'https://player.vimeo.com/video/' +
          vimeoId
        )
      }
    }
  }
  catch {
    return ''
  }


  return ''
}


function isDirectVideoUrl(
  value
) {
  const href =
    normalizeSourceUrl(
      value
    )


  return /\.(?:mp4|webm|ogg)(?:[?#].*)?$/i.test(
    href
  )
}


// ============================================================
// TTC ROUTE STOPS
// ============================================================

function normalizeTtcRouteStops(
  value
) {
  const source =
    Array.isArray(
      value
    )
      ? value
      : []


  return source
    .map(
      (
        stop,
        index
      ) => {
        const longitude =
          Number(
            stop?.longitude
          )


        const latitude =
          Number(
            stop?.latitude
          )


        if (
          !Number.isFinite(
            longitude
          ) ||
          !Number.isFinite(
            latitude
          )
        ) {
          return null
        }


        return {
          id:
            String(
              stop?.id ||
              `ttc-route-stop-${index + 1}`
            ),

          label:
            String(
              stop?.label ||
              stop?.name ||
              ''
            )
              .trim(),

          longitude,

          latitude,
        }
      }
    )
    .filter(
      Boolean
    )
}


// ============================================================
// NORMALIZE PIN
// ============================================================

function normalizePinRecord(
  record
) {
  return {
    ...record,

    sourceUrl:
      normalizeSourceUrl(
        record.sourceUrl
      ),

    imageUrl:
      normalizeSourceUrl(
        record.imageUrl
      ),

    videoUrl:
      normalizeSourceUrl(
        record.videoUrl
      ),

    businessUrl:
      normalizeSourceUrl(
        record.businessUrl
      ),

    pinPositionMode:
      record.pinPositionMode ||
      'auto',

    searchedLongitude:
      record.searchedLongitude ??
      record.longitude ??
      null,

    searchedLatitude:
      record.searchedLatitude ??
      record.latitude ??
      null,

    ttcRouteEnabled:
      record.ttcRouteEnabled ===
        true ||
      normalizeTtcRouteStops(
        record.ttcRouteStops
      ).length >
        0,

    ttcRouteStops:
      normalizeTtcRouteStops(
        record.ttcRouteStops
      ),
  }
}


// ============================================================
// HISTORIC SHARED LAYERS
// ============================================================

function normalizeHistoricAdditionalLayerIds(
  value,
  primaryLayerId =
    ''
) {
  const primary =
    String(
      primaryLayerId ||
      ''
    )
      .trim()


  return Array.from(
    new Set(
      (
        Array.isArray(
          value
        )
          ? value
          : []
      )
        .map(
          (layerId) =>
            String(
              layerId ||
              ''
            )
              .trim()
        )
        .filter(
          (layerId) =>
            Boolean(
              layerId
            ) &&
            layerId !==
              primary
        )
    )
  )
}


function getHistoricMembershipLayerIds(
  record
) {
  const primary =
    String(
      record?.historicLayerId ||
      ''
    )
      .trim()


  return Array.from(
    new Set(
      [
        primary,
        ...normalizeHistoricAdditionalLayerIds(
          record?.additionalHistoricLayerIds,
          primary
        ),
      ]
        .filter(
          Boolean
        )
    )
  )
}


function removeHistoricMembershipLayers(
  record,
  removedLayerIds,
  layers =
    []
) {
  const removed =
    removedLayerIds instanceof
      Set
      ? removedLayerIds
      : new Set(
          Array.isArray(
            removedLayerIds
          )
            ? removedLayerIds
            : [
                removedLayerIds,
              ]
        )


  const remainingLayerIds =
    getHistoricMembershipLayerIds(
      record
    )
      .filter(
        (layerId) =>
          !removed.has(
            layerId
          )
      )


  if (
    remainingLayerIds.length ===
      0
  ) {
    return null
  }


  const currentPrimary =
    String(
      record?.historicLayerId ||
      ''
    )
      .trim()


  const nextPrimaryId =
    remainingLayerIds.includes(
      currentPrimary
    )
      ? currentPrimary
      : remainingLayerIds[0]


  const nextPrimaryLayer =
    (
      Array.isArray(
        layers
      )
        ? layers
        : []
    )
      .find(
        (layer) =>
          layer?.id ===
            nextPrimaryId
      ) ||
    null


  return {
    ...record,

    historicLayerId:
      nextPrimaryId,

    historicCategoryId:
      nextPrimaryLayer?.categoryId ||
      '',

    additionalHistoricLayerIds:
      remainingLayerIds.filter(
        (layerId) =>
          layerId !==
            nextPrimaryId
      ),
  }
}


function historicRecordHasLayer(
  record,
  layerId
) {
  const target =
    String(
      layerId ||
      ''
    )
      .trim()


  if (
    !target
  ) {
    return false
  }


  if (
    record?.historicLayerId ===
      target
  ) {
    return true
  }


  return normalizeHistoricAdditionalLayerIds(
    record?.additionalHistoricLayerIds,
    record?.historicLayerId
  )
    .includes(
      target
    )
}


function historicRecordHasCategory(
  record,
  categoryId,
  layers =
    []
) {
  const target =
    String(
      categoryId ||
      ''
    )
      .trim()


  if (
    !target
  ) {
    return false
  }


  if (
    record?.historicCategoryId ===
      target
  ) {
    return true
  }


  const sharedLayerIds =
    new Set(
      normalizeHistoricAdditionalLayerIds(
        record?.additionalHistoricLayerIds,
        record?.historicLayerId
      )
    )


  if (
    sharedLayerIds.size ===
      0
  ) {
    return false
  }


  return (
    Array.isArray(
      layers
    )
      ? layers
      : []
  )
    .some(
      (layer) =>
        layer?.categoryId ===
          target &&
        sharedLayerIds.has(
          layer?.id
        )
    )
}


// ============================================================
// NORMALIZE HISTORIC
// ============================================================

function normalizeHistoricRecord(
  record
) {
  if (
    record.type !==
    'historic'
  ) {
    return record
  }


  const pinRecord =
    normalizePinRecord(
      record
    )


  const existingYear =
    pinRecord.year ||
    pinRecord.startYear ||
    ''


  return {
    ...EMPTY_HISTORIC,
    ...pinRecord,

    timeMode:
      pinRecord.timeMode ||
      'event',

    year:
      existingYear,

    startYear:
      pinRecord.startYear ||
      (
        pinRecord.timeMode ===
          'range' ||
        pinRecord.timeMode ===
          'present'
          ? existingYear
          : ''
      ),

    layerPlacementMode:
      pinRecord.layerPlacementMode ||
      'auto',

    layerOverrideType:
      pinRecord.layerOverrideType ||
      '',

    layerOverrideYear:
      pinRecord.layerOverrideYear ||
      '',

    additionalHistoricLayerIds:
      normalizeHistoricAdditionalLayerIds(
        pinRecord.additionalHistoricLayerIds,
        pinRecord.historicLayerId
      ),

    issueIds:
      Array.isArray(
        pinRecord.issueIds
      )
        ? pinRecord.issueIds
        : [],

    issueSection:
      pinRecord.issueSection ||
      '',

    editorialStatus:
      pinRecord.editorialStatus ||
      'researching',

    pinIcon:
      getHistoricPinIcon(
        pinRecord.pinIcon
      ).id,

    pinPositionMode:
      pinRecord.pinPositionMode ||
      'auto',

    searchedLongitude:
      pinRecord.searchedLongitude ??
      pinRecord.longitude ??
      null,

    searchedLatitude:
      pinRecord.searchedLatitude ??
      pinRecord.latitude ??
      null,
  }
}


// ============================================================
// COMPONENT
// ============================================================

function AdminRoom() {
  const cityKeys =
    Object.keys(
      CITIES
    )


  const initialCityKey =
    cityKeys.includes(
      'toronto'
    )
      ? 'toronto'
      : cityKeys[0]


  const [
    cityKey,
    setCityKey,
  ] =
    useState(
      initialCityKey
    )


  const city =
    CITIES[
      cityKey
    ]


  const historicalLayers =
    useMemo(
      () =>
        getHistoricalLayers(
          city
        ),
      [
        city,
      ]
    )


  const [
    tab,
    setTab,
  ] =
    useState(
      'news'
    )


  const [
    reviewRange,
    setReviewRange,
  ] =
    useState(
      '30'
    )


  const [
    newsroomSourceFilter,
    setNewsroomSourceFilter,
  ] =
    useState(
      'all'
    )


  const [
    newsroomActionFilter,
    setNewsroomActionFilter,
  ] =
    useState(
      'all'
    )


  const [
    publishedNewsSourceFilter,
    setPublishedNewsSourceFilter,
  ] =
    useState(
      'all'
    )


  const [
    publishedNewsStatusFilter,
    setPublishedNewsStatusFilter,
  ] =
    useState(
      'live'
    )


  const [
    publishedNewsSort,
    setPublishedNewsSort,
  ] =
    useState(
      'activity'
    )


  const [
    publishedNewsSearch,
    setPublishedNewsSearch,
  ] =
    useState(
      ''
    )


  const [
    newTypeFilter,
    setNewTypeFilter,
  ] =
    useState(
      'all'
    )


  const [
    newStatusFilter,
    setNewStatusFilter,
  ] =
    useState(
      'all'
    )


  const [
    allNewsItems,
    setAllNewsItems,
  ] =
    useState(
      () =>
        getNewsItems()
          .map(
            normalizePinRecord
          )
    )


  const [
    allNewItems,
    setAllNewItems,
  ] =
    useState(
      () =>
        getNewItems()
          .map(
            normalizePinRecord
          )
    )


  const [
    allHistoricItems,
    setAllHistoricItems,
  ] =
    useState(
      () =>
        getHistoricItems()
          .map(
            normalizeHistoricRecord
          )
    )


  const [
    historicIssues,
    setHistoricIssues,
  ] =
    useState(
      () => {
        const existing =
          getHistoricIssues()


        return existing.length >
          0
          ? existing
          : [
              makeDefaultHistoricIssue(),
            ]
      }
    )


  const [
    historicCategories,
    setHistoricCategories,
  ] =
    useState(
      () =>
        getHistoricCategories()
    )


  const [
    historicLayers,
    setHistoricLayers,
  ] =
    useState(
      () =>
        getHistoricLayers()
    )


  const [
    historicPersistenceReady,
    setHistoricPersistenceReady,
  ] =
    useState(
      false
    )


  const [
    selectedHistoricCategoryId,
    setSelectedHistoricCategoryId,
  ] =
    useState(
      ''
    )


  const [
    selectedHistoricLayerId,
    setSelectedHistoricLayerId,
  ] =
    useState(
      ''
    )


  const [
    historicLibrarySearch,
    setHistoricLibrarySearch,
  ] =
    useState(
      ''
    )


  const [
    historicCategoryEditorOpen,
    setHistoricCategoryEditorOpen,
  ] =
    useState(
      false
    )


  const [
    historicCategoryEditingId,
    setHistoricCategoryEditingId,
  ] =
    useState(
      ''
    )


  const [
    historicCategoryDraft,
    setHistoricCategoryDraft,
  ] =
    useState({
      title:
        '',
      description:
        '',
      pinIcon:
        'map-pin',
      status:
        'published',
      displayOrder:
        0,
    })


  const [
    historicLayerEditorOpen,
    setHistoricLayerEditorOpen,
  ] =
    useState(
      false
    )


  const [
    historicLayerEditingId,
    setHistoricLayerEditingId,
  ] =
    useState(
      ''
    )


  const [
    historicLayerDraft,
    setHistoricLayerDraft,
  ] =
    useState({
      title:
        '',
      description:
        '',
      pinIcon:
        'map-pin',
      status:
        'published',
      displayOrder:
        0,
    })


  // TOP EATS annual JSON import is an explicit Admin action, never a feed.
  const [topEatsImport, setTopEatsImport] = useState(null)
  const [topEatsImportMessage, setTopEatsImportMessage] = useState('')
  const [topEatsImportRunning, setTopEatsImportRunning] = useState(false)

  const [
    historicBulkImportOpen,
    setHistoricBulkImportOpen,
  ] =
    useState(
      false
    )


  const [
    historicBulkImportText,
    setHistoricBulkImportText,
  ] =
    useState(
      ''
    )


  const [
    historicBulkImportStatus,
    setHistoricBulkImportStatus,
  ] =
    useState(
      ''
    )


  const [
    historicBulkImportRunning,
    setHistoricBulkImportRunning,
  ] =
    useState(
      false
    )


  const [
    historicLastBatchIds,
    setHistoricLastBatchIds,
  ] =
    useState(
      () =>
        readHistoricLastBatchIds(
          initialCityKey
        )
    )


  const [
    selectedHistoricIssueId,
    setSelectedHistoricIssueId,
  ] =
    useState(
      'historic-issue-001'
    )


  const [
    historicRecordFilter,
    setHistoricRecordFilter,
  ] =
    useState(
      'drafts'
    )


  const [
    historicIssueEditorOpen,
    setHistoricIssueEditorOpen,
  ] =
    useState(
      false
    )


  const [
    historicIssueEditingId,
    setHistoricIssueEditingId,
  ] =
    useState(
      ''
    )


  const [
    historicIssueDraft,
    setHistoricIssueDraft,
  ] =
    useState(
      () =>
        makeHistoricIssueDraft(
          initialCityKey
        )
    )


  const [
    historicIssueNewSectionTitle,
    setHistoricIssueNewSectionTitle,
  ] =
    useState('')


  const [
    historicPinIconSearch,
    setHistoricPinIconSearch,
  ] =
    useState('')


  const [
    historicPinIconCategory,
    setHistoricPinIconCategory,
  ] =
    useState(
      'all'
    )


  useEffect(
    () => {
      let cancelled =
        false


      initializeHistoricAdminPersistence()
        .then(
          (
            snapshot
          ) => {
            if (
              cancelled
            ) {
              return
            }


            setAllHistoricItems(
              snapshot.items
                .map(
                  normalizeHistoricRecord
                )
            )


            setHistoricIssues(
              snapshot.issues.length >
                0
                ? snapshot.issues
                : [
                    makeDefaultHistoricIssue(),
                  ]
            )


            setHistoricCategories(
              snapshot.categories ||
                []
            )


            setHistoricLayers(
              snapshot.layers ||
                []
            )


            setHistoricPersistenceReady(
              true
            )
          }
        )
        .catch(
          (
            error
          ) => {
            console.error(
              'HISTORIC PERSISTENCE INIT ERROR:',
              error
            )


            if (
              !cancelled
            ) {
              setHistoricPersistenceReady(
                true
              )
            }
          }
        )


      return () => {
        cancelled =
          true
      }
    },
    []
  )


  useEffect(
    () => {
      setHistoricLastBatchIds(
        readHistoricLastBatchIds(
          cityKey
        )
      )
    },
    [
      cityKey,
    ]
  )


  useEffect(
    () => {
      if (
        !historicPersistenceReady
      ) {
        return
      }


      saveHistoricIssues(
        historicIssues
      )
    },
    [
      historicIssues,
      historicPersistenceReady,
    ]
  )


  const [
    allNewsReviewItems,
    setAllNewsReviewItems,
  ] =
    useState(
      () =>
        getNewsReviewItems()
          .map(
            normalizePinRecord
          )
    )


  const [
    allNewReviewItems,
    setAllNewReviewItems,
  ] =
    useState(
      () =>
        getNewReviewItems()
          .map(
            normalizePinRecord
          )
    )


  const [
    adminStorePersistenceReady,
    setAdminStorePersistenceReady,
  ] =
    useState(
      false
    )


  useEffect(
    () => {
      let cancelled =
        false


      hydrateAdminStoresFromPostgres()
        .then(
          async (result) => {
            if (
              cancelled
            ) {
              return
            }

            // The Fire feed filter cannot clean records already stored in
            // Postgres. Reject those after hydration, before displaying counts.
            // Never write on a failed/non-authoritative Postgres read.
            if (result?.authoritative === true) {
              try {
                await rejectStoredExcludedTorontoFireRecords()
              } catch (error) {
                console.error('TORONTO FIRE · STORED REJECTION FAILED:', error)
              }
            }

            if (cancelled) return


            setAllNewsItems(
              getNewsItems()
                .map(
                  normalizePinRecord
                )
            )


            setAllNewItems(
              getNewItems()
                .map(
                  normalizePinRecord
                )
            )


            setAllNewsReviewItems(
              getNewsReviewItems()
                .map(
                  normalizePinRecord
                )
            )


            setAllNewReviewItems(
              getNewReviewItems()
                .map(
                  normalizePinRecord
                )
            )


            setAdminStorePersistenceReady(
              true
            )
          }
        )
        .catch(
          (
            error
          ) => {
            console.error(
              'ADMIN STORE · POSTGRES HYDRATION ERROR:',
              error
            )


            if (
              !cancelled
            ) {
              setAdminStorePersistenceReady(
                true
              )
            }
          }
        )


      return () => {
        cancelled =
          true
      }
    },
    []
  )


  useEffect(
    () => {
      if (
        !adminStorePersistenceReady ||
        cityKey !==
          'toronto'
      ) {
        return undefined
      }


      let cancelled =
        false


      async function pullFarmersMarkets() {
        try {
          const response =
            await fetch(
              FARMERS_MARKETS_INCOMING_ENDPOINT,
              {
                headers: {
                  Accept:
                    'application/json',
                },
              }
            )


          const payload =
            await response.json()


          if (
            !response.ok ||
            payload?.ok !==
              true ||
            !Array.isArray(
              payload?.records
            )
          ) {
            throw new Error(
              payload?.error ||
              (
                'Farmers markets ingestion failed · ' +
                response.status
              )
            )
          }


          // Farmers' Markets are already filtered server-side against
          // rejected source IDs and successfully published market pins.
          // Merge them directly into the NEW review queue instead of
          // routing through generic processed-scraper history. This lets
          // a market recover automatically if an older browser approval
          // acknowledged it even though the public save did not finish.
          const latestReview =
            getNewReviewItems()
              .map(
                normalizePinRecord
              )


          const existingFarmersKeys =
            new Set(
              latestReview
                .filter(
                  isFarmersMarketRecord
                )
                .map(
                  (record) =>
                    String(
                      record?.externalId ||
                      record?.sourceId ||
                      ''
                    )
                )
                .filter(
                  Boolean
                )
            )


          const incomingFarmers =
            payload.records
              .map(
                (record) =>
                  normalizePinRecord({
                    ...record,

                    id:
                      record.id ||
                      createAdminId(
                        'new-review'
                      ),

                    city:
                      'toronto',

                    type:
                      'new',

                    category:
                      'market',

                    communityType:
                      'farmers-market',

                    lifecycleOverride:
                      'keep-live',

                    reviewStatus:
                      'pending',

                    active:
                      false,

                    receivedAt:
                      record.receivedAt ||
                      new Date()
                        .toISOString(),
                  })
              )
              .filter(
                (record) => {
                  const key =
                    String(
                      record?.externalId ||
                      record?.sourceId ||
                      ''
                    )


                  return (
                    key &&
                    !existingFarmersKeys.has(
                      key
                    )
                  )
                }
              )


          const nextReview =
            incomingFarmers.length >
              0
              ? [
                  ...incomingFarmers,
                  ...latestReview,
                ]
              : latestReview


          if (
            incomingFarmers.length >
              0
          ) {
            saveNewReviewItems(
              nextReview
            )
          }


          if (
            !cancelled
          ) {
            setAllNewReviewItems(
              nextReview
            )
          }
        }
        catch (
          error
        ) {
          console.warn(
            'FARMERS MARKETS · INGEST FAILED:',
            error
          )
        }
      }


      void pullFarmersMarkets()


      const interval =
        window.setInterval(
          pullFarmersMarkets,
          FARMERS_MARKETS_ADMIN_POLL_MS
        )


      return () => {
        cancelled =
          true


        window.clearInterval(
          interval
        )
      }
    },
    [
      adminStorePersistenceReady,
      cityKey,
    ]
  )


  const newsItems =
    allNewsItems.filter(
      (record) =>
        belongsToCity(
          record,
          cityKey
        )
    )


  const newItems =
    allNewItems.filter(
      (record) =>
        belongsToCity(
          record,
          cityKey
        )
    )


  const historicItems =
    allHistoricItems.filter(
      (record) =>
        belongsToCity(
          record,
          cityKey
        )
    )


  const cityHistoricCategories =
    historicCategories
      .filter(
        (category) =>
          belongsToCity(
            category,
            cityKey
          )
      )
      .sort(
        (
          a,
          b
        ) => (
          Number(
            a.displayOrder ||
              0
          ) -
          Number(
            b.displayOrder ||
              0
          )
        ) ||
          String(
            a.title ||
              ''
          )
            .localeCompare(
              String(
                b.title ||
                  ''
              )
            )
      )


  const selectedHistoricCategory =
    cityHistoricCategories.find(
      (category) =>
        category.id ===
        selectedHistoricCategoryId
    ) ||
    null


  const selectedHistoricCategoryKey =
    selectedHistoricCategory?.id ||
    ''


  const cityHistoricLayers =
    historicLayers
      .filter(
        (layer) =>
          belongsToCity(
            layer,
            cityKey
          )
      )
      .sort(
        (
          a,
          b
        ) => (
          Number(
            a.displayOrder ||
              0
          ) -
          Number(
            b.displayOrder ||
              0
          )
        ) ||
          String(
            a.title ||
              ''
          )
            .localeCompare(
              String(
                b.title ||
                  ''
              )
            )
      )


  const selectedCategoryHistoricLayers =
    cityHistoricLayers.filter(
      (layer) =>
        !selectedHistoricCategoryKey ||
        layer.categoryId ===
          selectedHistoricCategoryKey
    )


  const selectedHistoricLayer =
    selectedCategoryHistoricLayers.find(
      (layer) =>
        layer.id ===
        selectedHistoricLayerId
    ) ||
    null


  const selectedHistoricLayerKey =
    selectedHistoricLayer?.id ||
    ''


  const historicLibraryRecords =
    useMemo(
      () => {
        const search =
          String(
            historicLibrarySearch ||
            ''
          )
            .trim()
            .toLowerCase()


        return historicItems
          .filter(
            (record) =>
              !selectedHistoricCategoryKey ||
              historicRecordHasCategory(
                record,
                selectedHistoricCategoryKey,
                cityHistoricLayers
              )
          )
          .filter(
            (record) =>
              !selectedHistoricLayerKey ||
              historicRecordHasLayer(
                record,
                selectedHistoricLayerKey
              )
          )
          .filter(
            (record) => {
              if (
                !search
              ) {
                return true
              }


              return [
                record.title,
                record.description,
                record.location,
                record.intersection,
                record.source,
                record.year,
              ]
                .join(
                  ' '
                )
                .toLowerCase()
                .includes(
                  search
                )
            }
          )
          .sort(
            (
              a,
              b
            ) =>
              getHistoricAnchorYear(
                b
              ) -
              getHistoricAnchorYear(
                a
              )
          )
      },
      [
        historicItems,
        historicLibrarySearch,
        selectedHistoricCategoryKey,
        selectedHistoricLayerKey,
        historicLayers,
        cityKey,
      ]
    )


  const cityHistoricIssues =
    historicIssues.filter(
      (issue) =>
        belongsToCity(
          issue,
          cityKey
        )
    )


  const selectedHistoricIssue =
    cityHistoricIssues.find(
      (issue) =>
        issue.id ===
        selectedHistoricIssueId
    ) ||
    cityHistoricIssues[0] ||
    null


  const selectedHistoricIssueRecords =
    selectedHistoricIssue
      ? historicItems.filter(
          (record) =>
            Array.isArray(
              record.issueIds
            ) &&
            record.issueIds.includes(
              selectedHistoricIssue.id
            )
        )
      : []


  const selectedHistoricIssueDraftCount =
    selectedHistoricIssueRecords.filter(
      (record) =>
        record.active ===
        false
    )
      .length


  const selectedHistoricIssuePublishedCount =
    selectedHistoricIssueRecords.filter(
      (record) =>
        record.active !==
        false
    )
      .length


  const selectedHistoricIssueSections =
    getHistoricIssueSections({
      issue:
        selectedHistoricIssue,

      records:
        selectedHistoricIssueRecords,
    })


  const historicDraftCount =
    historicItems.filter(
      (record) =>
        record.active ===
        false
    )
      .length


  const historicPublishedCount =
    historicItems.filter(
      (record) =>
        record.active !==
        false
    )
      .length


  const historicLastBatchExistingCount =
    historicLastBatchIds.filter(
      (id) =>
        historicItems.some(
          (record) =>
            record.id ===
              id
        )
    )
      .length


  const newsReviewItems =
    allNewsReviewItems.filter(
      (record) =>
        belongsToCity(
          record,
          cityKey
        )
    )


  const newReviewItems =
    allNewReviewItems.filter(
      (record) =>
        belongsToCity(
          record,
          cityKey
        )
    )


  const [
    draft,
    setDraft,
  ] =
    useState(
      () =>
        makeNewsDraft(
          initialCityKey
        )
    )


  const draftHistoricLayers =
    cityHistoricLayers.filter(
      (layer) =>
        !draft.historicCategoryId ||
        layer.categoryId ===
          draft.historicCategoryId
    )


  const draftHistoricMembershipLayerIds =
    getHistoricMembershipLayerIds(
      draft
    )


  const selectedHistoricPinIcon =
    getHistoricPinIcon(
      draft.pinIcon
    )


  const filteredHistoricPinIcons =
    useMemo(
      () => {
        const search =
          String(
            historicPinIconSearch ||
            ''
          )
            .trim()
            .toLowerCase()


        return HISTORIC_PIN_ICONS.filter(
          (
            icon
          ) => {
            if (
              historicPinIconCategory !==
                'all' &&
              icon.category !==
                historicPinIconCategory
            ) {
              return false
            }


            if (
              !search
            ) {
              return true
            }


            return [
              icon.id,
              icon.label,
              icon.category,
              icon.keywords,
            ]
              .join(
                ' '
              )
              .toLowerCase()
              .includes(
                search
              )
          }
        )
      },
      [
        historicPinIconSearch,
        historicPinIconCategory,
      ]
    )


  const [
    editingId,
    setEditingId,
  ] =
    useState(null)


  const [
    editingReviewId,
    setEditingReviewId,
  ] =
    useState(null)


  const [
    approvingReviewId,
    setApprovingReviewId,
  ] =
    useState(null)


  const [
    scraperRunning,
    setScraperRunning,
  ] =
    useState(false)


  const [
    scraperResult,
    setScraperResult,
  ] =
    useState(null)


  const [
    scraperError,
    setScraperError,
  ] =
    useState('')


  const [
    tpsInboxRunning,
    setTpsInboxRunning,
  ] =
    useState(false)


  const [
    tpsInboxResult,
    setTpsInboxResult,
  ] =
    useState(null)


  const [
    tpsInboxError,
    setTpsInboxError,
  ] =
    useState('')


  const [
    recordsPanel,
    setRecordsPanel,
  ] =
    useState(
      'review'
    )


  const records =
    tab === 'news'
      ? newsItems
      : tab === 'new'
        ? newItems
        : historicItems


  const reviewItems =
    tab === 'news'
      ? newsReviewItems
      : tab === 'new'
        ? newReviewItems
        : []


  const scraperAvailable =
    hasCityScraper({
      cityKey,

      type:
        tab,
    })


  const historicPlacement =
    useMemo(
      () => {
        if (
          tab !==
          'historic'
        ) {
          return null
        }


        return getHistoricPlacementSummary({
          city,

          record:
            draft,
        })
      },
      [
        tab,
        city,
        draft,
      ]
    )


  const historicPreviewLayer =
    useMemo(
      () => {
        if (
          tab !==
          'historic'
        ) {
          return null
        }


        if (
          draft.layerPlacementMode ===
            'manual'
        ) {
          const year =
            Number(
              draft.layerOverrideYear
            )


          if (
            !Number.isFinite(
              year
            ) ||
            !draft.layerOverrideType
          ) {
            return null
          }


          return (
            historicalLayers.find(
              (layer) =>
                layer.layerType ===
                  draft.layerOverrideType &&
                layer.year ===
                  year
            ) ||
            null
          )
        }


        const automaticLayers =
          getAutomaticHistoricLayers({
            city,

            record:
              draft,
          })


        return (
          automaticLayers[0] ||
          null
        )
      },
      [
        tab,
        city,
        draft,
        historicalLayers,
      ]
    )


  const attentionByCity =
    useMemo(
      () => {
        return cityKeys
          .map(
            (key) => {
              const news =
                allNewsReviewItems.filter(
                  (record) =>
                    belongsToCity(
                      record,
                      key
                    )
                )
                  .length


              const newCount =
                allNewReviewItems.filter(
                  (record) =>
                    belongsToCity(
                      record,
                      key
                    )
                )
                  .length


              return {
                cityKey:
                  key,

                city:
                  CITIES[
                    key
                  ],

                news,

                newCount,

                total:
                  news +
                  newCount,
              }
            }
          )
          .sort(
            (
              a,
              b
            ) =>
              b.total -
              a.total
          )
      },
      [
        allNewsReviewItems,
        allNewReviewItems,
        cityKeys,
      ]
    )


  const sortedRecords =
    useMemo(
      () => {
        return [
          ...records,
        ]
          .sort(
            (
              a,
              b
            ) => {
              if (
                tab ===
                'historic'
              ) {
                return (
                  getHistoricAnchorYear(
                    b
                  ) -
                  getHistoricAnchorYear(
                    a
                  )
                )
              }


              const dateA =
                getPublishedActivityTimestamp(
                  a,
                  tab
                )


              const dateB =
                getPublishedActivityTimestamp(
                  b,
                  tab
                )


              return (
                dateB -
                dateA
              )
            }
          )
      },
      [
        records,
        tab,
      ]
    )


  // ==========================================================
  // PUBLISHED NEWS DESK
  // ==========================================================

  const publishedNewsSourceCounts =
    useMemo(
      () => {
        const counts = {
          all:
            0,

          police:
            0,

          fire:
            0,

          transit:
            0,

          other:
            0,
        }


        if (
          tab !==
            'news'
        ) {
          return counts
        }


        sortedRecords.forEach(
          (
            record
          ) => {
            counts.all++


            const key =
              getNewsroomSourceKey(
                record
              )


            if (
              Object.prototype.hasOwnProperty.call(
                counts,
                key
              )
            ) {
              counts[
                key
              ]++
            }
          }
        )


        return counts
      },
      [
        tab,
        sortedRecords,
      ]
    )


  const publishedNewsStatusCounts =
    useMemo(
      () => {
        const sourceFiltered =
          tab ===
            'news' &&
          publishedNewsSourceFilter !==
            'all'
            ? sortedRecords.filter(
                (
                  record
                ) =>
                  newsroomRecordMatchesSource(
                    record,
                    publishedNewsSourceFilter
                  )
              )
            : sortedRecords


        return {
          all:
            sourceFiltered.length,

          live:
            sourceFiltered.filter(
              (
                record
              ) =>
                record.active !==
                  false
            )
              .length,

          unpublished:
            sourceFiltered.filter(
              (
                record
              ) =>
                record.active ===
                  false
            )
              .length,
        }
      },
      [
        tab,
        sortedRecords,
        publishedNewsSourceFilter,
      ]
    )


  const filteredPublishedRecords =
    useMemo(
      () => {
        let next = [
          ...sortedRecords,
        ]


        if (
          tab ===
            'historic'
        ) {
          if (
            historicRecordFilter ===
              'last-batch'
          ) {
            const batchOrder =
              new Map(
                historicLastBatchIds.map(
                  (
                    id,
                    index
                  ) => [
                    id,
                    index,
                  ]
                )
              )


            next =
              next
                .filter(
                  (record) =>
                    batchOrder.has(
                      record.id
                    )
                )
                .sort(
                  (
                    a,
                    b
                  ) =>
                    (
                      batchOrder.get(
                        a.id
                      ) ??
                      Number.MAX_SAFE_INTEGER
                    ) -
                    (
                      batchOrder.get(
                        b.id
                      ) ??
                      Number.MAX_SAFE_INTEGER
                    )
                )
          }
          else {
            if (
              historicRecordFilter ===
                'drafts'
            ) {
              next =
                next.filter(
                  (record) =>
                    record.active ===
                      false
                )
            }
            else {
              next =
                next.filter(
                  (record) =>
                    record.active !==
                    false
                )
            }


            if (
              selectedHistoricCategoryId
            ) {
              next =
                next.filter(
                  (record) =>
                    historicRecordHasCategory(
                      record,
                      selectedHistoricCategoryId,
                      cityHistoricLayers
                    )
                )
            }


            if (
              selectedHistoricLayerId
            ) {
              next =
                next.filter(
                  (record) =>
                    historicRecordHasLayer(
                      record,
                      selectedHistoricLayerId
                    )
                )
            }


            next.sort(
              (
                a,
                b
              ) =>
                (
                  new Date(
                    b.createdAt ||
                    b.updatedAt ||
                    0
                  )
                    .getTime() ||
                  0
                ) -
                (
                  new Date(
                    a.createdAt ||
                    a.updatedAt ||
                    0
                  )
                    .getTime() ||
                  0
                )
            )
          }
        }
        if (
          tab ===
            'new'
        ) {
          next =
            next.filter(
              (record) =>
                newRecordMatchesType(
                  record,
                  newTypeFilter
                )
            )
        }


        if (
          tab ===
            'news' &&
          publishedNewsSourceFilter !==
            'all'
        ) {
          next =
            next.filter(
              (
                record
              ) =>
                newsroomRecordMatchesSource(
                  record,
                  publishedNewsSourceFilter
                )
            )
        }


        if (
          tab ===
            'news' &&
          publishedNewsStatusFilter ===
            'live'
        ) {
          next =
            next.filter(
              (
                record
              ) =>
                record.active !==
                  false
            )
        }
        else if (
          tab ===
            'news' &&
          publishedNewsStatusFilter ===
            'unpublished'
        ) {
          next =
            next.filter(
              (
                record
              ) =>
                record.active ===
                  false
            )
        }


        const search =
          String(
            publishedNewsSearch ||
            ''
          )
            .trim()
            .toLowerCase()


        if (
          tab ===
            'news' &&
          search
        ) {
          next =
            next.filter(
              (
                record
              ) =>
                [
                  record.title,
                  record.description,
                  record.location,
                  record.intersection,
                  record.source,
                  record.category,
                  record.caseNumber,
                  record.incidentNumber,
                  record.ttcRoutes,
                ]
                  .flat()
                  .filter(
                    Boolean
                  )
                  .join(
                    ' '
                  )
                  .toLowerCase()
                  .includes(
                    search
                  )
            )
        }


        if (
          tab ===
            'news'
        ) {
          next.sort(
            (
              a,
              b
            ) => {
              if (
                publishedNewsSort ===
                  'newest'
              ) {
                return (
                  new Date(
                    getNewsSourceTimestamp(
                      b
                    ) ||
                    0
                  )
                    .getTime() -
                  new Date(
                    getNewsSourceTimestamp(
                      a
                    ) ||
                    0
                  )
                    .getTime()
                )
              }


              if (
                publishedNewsSort ===
                  'expires'
              ) {
                const aExpiry =
                  new Date(
                    getNewsExpiresAt(
                      a
                    ) ||
                    '9999-12-31T23:59:59.999Z'
                  )
                    .getTime()


                const bExpiry =
                  new Date(
                    getNewsExpiresAt(
                      b
                    ) ||
                    '9999-12-31T23:59:59.999Z'
                  )
                    .getTime()


                return (
                  aExpiry -
                  bExpiry
                )
              }


              if (
                publishedNewsSort ===
                  'title'
              ) {
                return String(
                  a.title ||
                  ''
                )
                  .localeCompare(
                    String(
                      b.title ||
                      ''
                    )
                  )
              }


              return (
                getPublishedActivityTimestamp(
                  b,
                  tab
                ) -
                getPublishedActivityTimestamp(
                  a,
                  tab
                )
              )
            }
          )
        }


        return next
      },
      [
        tab,
        sortedRecords,
        publishedNewsSourceFilter,
        publishedNewsStatusFilter,
        publishedNewsSort,
        publishedNewsSearch,
        historicRecordFilter,
        historicLastBatchIds,
        selectedHistoricCategoryId,
        selectedHistoricLayerId,
        historicLayers,
        cityKey,
        newTypeFilter,
      ]
    )


  // ==========================================================
  // FILTERED REVIEW ITEMS
  // ==========================================================

  const filteredReviewItems =
    useMemo(
      () => {
        return reviewItems
          .filter(
            (record) =>
              reviewRecordMatchesRange({
                record,

                tab,

                range:
                  reviewRange,
              })
          )
          .filter(
            (record) => {
              if (
                tab !==
                  'news'
              ) {
                return true
              }


              return newsroomRecordMatchesSource(
                record,
                newsroomSourceFilter
              )
            }
          )
          .filter(
            (record) => {
              if (
                tab !==
                  'news'
              ) {
                return true
              }


              return newsroomRecordMatchesAction(
                record,
                newsroomActionFilter
              )
            }
          )
          .filter(
            (record) => {
              if (
                tab !==
                'new'
              ) {
                return true
              }


              return newRecordMatchesType(
                record,
                newTypeFilter
              )
            }
          )
          .filter(
            (record) => {
              if (
                tab !==
                'new'
              ) {
                return true
              }


              return newRecordMatchesStatus(
                record,
                newStatusFilter
              )
            }
          )
          .sort(
            (
              a,
              b
            ) => {
              const dateA =
                getDateTimestamp(
                  getRecordReviewDate(
                    a,
                    tab
                  )
                ) ||
                0


              const dateB =
                getDateTimestamp(
                  getRecordReviewDate(
                    b,
                    tab
                  )
                ) ||
                0


              return (
                dateB -
                dateA
              )
            }
          )
      },
      [
        reviewItems,
        reviewRange,
        newsroomSourceFilter,
        newsroomActionFilter,
        newTypeFilter,
        newStatusFilter,
        tab,
      ]
    )


  // ==========================================================
  // NEWSROOM SOURCE COUNTS
  // ==========================================================

  const newsroomSourceCounts =
    useMemo(
      () => {
        const counts = {
          all:
            0,

          police:
            0,

          fire:
            0,

          transit:
            0,

          other:
            0,
        }


        if (
          tab !==
            'news'
        ) {
          return counts
        }


        const dateFiltered =
          reviewItems.filter(
            (record) =>
              reviewRecordMatchesRange({
                record,

                tab,

                range:
                  reviewRange,
              })
          )


        dateFiltered.forEach(
          (
            record
          ) => {
            counts.all++


            const key =
              getNewsroomSourceKey(
                record
              )


            if (
              Object.prototype.hasOwnProperty.call(
                counts,
                key
              )
            ) {
              counts[
                key
              ]++
            }
          }
        )


        return counts
      },
      [
        tab,
        reviewItems,
        reviewRange,
      ]
    )


  // ==========================================================
  // NEWSROOM ACTION COUNTS
  // ==========================================================

  const newsroomActionCounts =
    useMemo(
      () => {
        const counts = {
          all:
            0,

          new:
            0,

          update:
            0,

          resolve:
            0,
        }


        if (
          tab !==
            'news'
        ) {
          return counts
        }


        reviewItems
          .filter(
            (record) =>
              reviewRecordMatchesRange({
                record,

                tab,

                range:
                  reviewRange,
              })
          )
          .filter(
            (record) =>
              newsroomRecordMatchesSource(
                record,
                newsroomSourceFilter
              )
          )
          .forEach(
            (
              record
            ) => {
              counts.all++


              const action =
                getNewsroomAction(
                  record
                )


              if (
                Object.prototype.hasOwnProperty.call(
                  counts,
                  action
                )
              ) {
                counts[
                  action
                ]++
              }
            }
          )


        return counts
      },
      [
        tab,
        reviewItems,
        reviewRange,
        newsroomSourceFilter,
      ]
    )


  // ==========================================================
  // NEW TYPE COUNTS
  // ==========================================================

  const newTypeCounts =
    useMemo(
      () => {
        const emptyCounts = {
          all:
            0,

          business:
            0,

          'top-eats': 0,

          community:
            0,
        }


        if (
          tab !==
          'new'
        ) {
          return emptyCounts
        }


        const dateFiltered =
          reviewItems
            .filter(
              (record) =>
                reviewRecordMatchesRange({
                  record,

                  tab,

                  range:
                    reviewRange,
                })
            )
            .filter(
              (record) =>
                newRecordMatchesType(
                  record,
                  'all'
                )
            )


        return {
          all:
            dateFiltered.length,

          business:
            dateFiltered.filter(
              (record) =>
                newRecordMatchesType(
                  record,
                  'business'
                )
            )
              .length,

          'top-eats': dateFiltered.filter((record) => newRecordMatchesType(record, 'top-eats')).length,

          community:
            dateFiltered.filter(
              (record) =>
                newRecordMatchesType(
                  record,
                  'community'
                )
            )
              .length,
        }
      },
      [
        tab,
        reviewItems,
        reviewRange,
      ]
    )


  const publishedNewTypeCounts =
    useMemo(
      () => {
        const emptyCounts = {
          all:
            0,

          business:
            0,

          'top-eats': 0,

          community:
            0,
        }


        if (
          tab !==
          'new'
        ) {
          return emptyCounts
        }


        const visibleRecords =
          sortedRecords.filter(
            (record) =>
              newRecordMatchesType(
                record,
                'all'
              )
          )


        return {
          all:
            visibleRecords.length,

          business:
            visibleRecords.filter(
              (record) =>
                newRecordMatchesType(
                  record,
                  'business'
                )
            )
              .length,

          'top-eats': visibleRecords.filter((record) => newRecordMatchesType(record, 'top-eats')).length,

          community:
            visibleRecords.filter(
              (record) =>
                newRecordMatchesType(
                  record,
                  'community'
                )
            )
              .length,
        }
      },
      [
        tab,
        sortedRecords,
      ]
    )


  // ==========================================================
  // NEW STATUS COUNTS
  // ==========================================================

  const newStatusCounts =
    useMemo(
      () => {
        const emptyCounts = {
          all:
            0,

          proposed:
            0,

          approved:
            0,

          construction:
            0,

          cancelled:
            0,

          'opening-soon':
            0,

          open:
            0,
        }


        if (
          tab !==
          'new'
        ) {
          return emptyCounts
        }


        const dateAndTypeFiltered =
          reviewItems
            .filter(
              (record) =>
                reviewRecordMatchesRange({
                  record,

                  tab,

                  range:
                    reviewRange,
                })
            )
            .filter(
              (record) =>
                newRecordMatchesType(
                  record,
                  newTypeFilter
                )
            )


        const counts = {
          ...emptyCounts,

          all:
            dateAndTypeFiltered.length,
        }


        dateAndTypeFiltered.forEach(
          (record) => {
            const status =
              String(
                record.status ||
                'proposed'
              )
                .toLowerCase()


            if (
              Object.prototype.hasOwnProperty.call(
                counts,
                status
              )
            ) {
              counts[
                status
              ]++
            }
          }
        )


        return counts
      },
      [
        tab,
        reviewItems,
        reviewRange,
        newTypeFilter,
      ]
    )


  // ==========================================================
  // GROUP REVIEW ITEMS BY DATE
  // ==========================================================

  const groupedReviewItems =
    useMemo(
      () => {
        const groups =
          []


        const groupMap =
          new Map()


        filteredReviewItems.forEach(
          (record) => {
            const key =
              dateKey(
                getRecordReviewDate(
                  record,
                  tab
                )
              )


            if (
              !groupMap.has(
                key
              )
            ) {
              const group = {
                key,

                label:
                  formatReviewDateHeading(
                    key
                  ),

                records:
                  [],
              }


              groupMap.set(
                key,
                group
              )


              groups.push(
                group
              )
            }


            groupMap
              .get(
                key
              )
              .records
              .push(
                record
              )
          }
        )


        return groups
      },
      [
        filteredReviewItems,
        tab,
      ]
    )


  // ==========================================================
  // TPS NEWSROOM INBOX
  // ==========================================================

  async function syncTpsNewsroom({
    silent =
      false,
  } = {}) {
    if (
      !silent &&
      tpsInboxRunning
    ) {
      return
    }


    if (
      !silent
    ) {
      setTpsInboxRunning(
        true
      )


      setTpsInboxError(
        ''
      )
    }


    try {
      const response =
        await fetch(
          TPS_NEWSROOM_ENDPOINT,
          {
            method:
              'GET',

            headers: {
              Accept:
                'application/json',
            },
          }
        )


      if (
        !response.ok
      ) {
        throw new Error(
          (
            'TPS newsroom request failed · ' +
            response.status
          )
        )
      }


      const payload =
        await response.json()


      const incoming =
        Array.isArray(
          payload?.records
        )
          ? payload.records
          : []


      const latestAllReview =
        getNewsReviewItems()
          .map(
            normalizePinRecord
          )


      const latestPublished =
        getNewsItems()
          .map(
            normalizePinRecord
          )


      const torontoReview =
        latestAllReview.filter(
          (
            record
          ) =>
            belongsToCity(
              record,
              'toronto'
            )
        )


      const otherReview =
        latestAllReview.filter(
          (
            record
          ) =>
            !belongsToCity(
              record,
              'toronto'
            )
        )


      let nextTorontoReview = [
        ...torontoReview,
      ]


      let nextPublished = [
        ...latestPublished,
      ]

      // Archive only after the replacement has been saved to the review
      // queue. Keep these targets separate from LOCATED/FOUND resolution.
      const tpsSupersededPins = new Map()


      let publishedTouched =
        false


      let added =
        0


      let updated =
        0


      let refreshed =
        0


      let skipped =
        0


      incoming.forEach(
        (
          rawIncomingRecord
        ) => {
          if (
            !rawIncomingRecord ||
            rawIncomingRecord.city !==
              'toronto' ||
            rawIncomingRecord.type !==
              'news' ||
            rawIncomingRecord.trustedSender ===
              false
          ) {
            skipped++


            return
          }


          const isLocatedResolution =
            String(
              rawIncomingRecord.category ||
              ''
            )
              .toLowerCase() ===
              'located'


          // Historical TPS emails can be replayed on refresh. Ignore an
          // older release when the map already holds a newer one for its case.
          // LOCATED/FOUND handling remains separate and untouched.
          const incomingDate = tpsOfficialReleaseDateMs(rawIncomingRecord)
          if (!isLocatedResolution && Number.isFinite(incomingDate) &&
              nextPublished.some((published) => {
                if (!isTpsNewsroomRecord(published) ||
                    !sameTpsCase(published, rawIncomingRecord) ||
                    published.active === false) return false
                const date = tpsOfficialReleaseDateMs(published)
                return Number.isFinite(date) && date > incomingDate
              })) {
            skipped++
            return
          }


          // A replayed older WANTED/photo bulletin must never replace a
          // newer ARRESTED release already waiting for editorial approval.
          if (
            !isLocatedResolution &&
            Number.isFinite(incomingDate) &&
            nextTorontoReview.some((review) => {
              if (!isTpsNewsroomRecord(review) ||
                  getNewsroomAction(review) === 'resolve' ||
                  !sameTpsCase(review, rawIncomingRecord)) return false
              const reviewDate = tpsOfficialReleaseDateMs(review)
              return Number.isFinite(reviewDate) && reviewDate > incomingDate
            })
          ) {
            skipped++
            return
          }


          const existingReviewIndex =
            nextTorontoReview.findIndex(
              (
                reviewRecord
              ) =>
                isTpsNewsroomRecord(
                  reviewRecord
                ) &&
                (
                  sameTpsIncident(
                    reviewRecord,
                    rawIncomingRecord
                  ) ||
                  (
                    isLocatedResolution &&
                    sameTpsCase(
                      reviewRecord,
                      rawIncomingRecord
                    )
                  )
                )
            )


          const matchingPublishedIndex =
            nextPublished.findIndex(
              (
                publishedRecord
              ) =>
                belongsToCity(
                  publishedRecord,
                  'toronto'
                ) &&
                isTpsNewsroomRecord(
                  publishedRecord
                ) &&
                (
                  sameTpsIncident(
                    publishedRecord,
                    rawIncomingRecord
                  ) ||
                  sameTpsCase(
                    publishedRecord,
                    rawIncomingRecord
                  )
                )
            )


          let matchingPublished =
            matchingPublishedIndex >=
              0
              ? nextPublished[
                  matchingPublishedIndex
                ]
              : null


          const serverAction =
            rawIncomingRecord.action ||
            'review'


          const requestedNewsroomAction =
            rawIncomingRecord.newsroomAction ||
            (
              rawIncomingRecord.category ===
                'located'
                ? 'resolve'
                : ''
            )


          const isResolve =
            requestedNewsroomAction ===
              'resolve'


          // --------------------------------------------------
          // EXISTING PUBLISHED TPS PIN · SILENT CHECK
          // --------------------------------------------------
          //
          // Same incident + same meaningful source content:
          //   update lastSeenAt / lastCheckedAt ONLY.
          //
          // Timestamps never create a NEWSROOM UPDATE.
          //
          // Old pins without a sourceSnapshot establish their
          // first baseline silently.
          //
          // --------------------------------------------------

          let meaningfulChanges =
            matchingPublished
              ? getOfficialSourceChanges(
                  matchingPublished,
                  rawIncomingRecord
                )
              : []


          const hadSourceBaseline =
            Boolean(
              matchingPublished?.sourceSnapshot
            )


          if (
            matchingPublished
          ) {
            const now =
              new Date()
                .toISOString()


            const observedPublished = {
              ...matchingPublished,

              firstSeenAt:
                matchingPublished.firstSeenAt ||
                now,

              lastSeenAt:
                now,

              lastCheckedAt:
                now,
            }


            if (
              !hadSourceBaseline
            ) {
              observedPublished.sourceSnapshot =
                buildNewsroomSourceSnapshot(
                  rawIncomingRecord
                )


              observedPublished.sourceFingerprint =
                getNewsroomSourceFingerprint(
                  rawIncomingRecord
                )


              observedPublished.sourceUpdatedAt =
                matchingPublished.sourceUpdatedAt ||
                matchingPublished.firstSeenAt ||
                now


              meaningfulChanges =
                []
            }


            nextPublished[
              matchingPublishedIndex
            ] =
              observedPublished


            matchingPublished =
              observedPublished


            publishedTouched =
              true
          }


          // A distinct official bulletin for the same case is not a silent
          // refresh, even when its source fields happen to match a legacy
          // baseline. The title and official broadcast date define versions.
          const officialNewerCaseRelease = Boolean(
            matchingPublished && !isLocatedResolution &&
            sameTpsCase(matchingPublished, rawIncomingRecord) &&
            !sameTpsRelease(matchingPublished, rawIncomingRecord) &&
            Number.isFinite(incomingDate) &&
            Number.isFinite(tpsOfficialReleaseDateMs(matchingPublished)) &&
            incomingDate > tpsOfficialReleaseDateMs(matchingPublished)
          )
          if (officialNewerCaseRelease && meaningfulChanges.length === 0) {
            meaningfulChanges = ['officialTpsRelease']
          }

          // A reused thumbnail alone is not proof of a new official release.
          // But a distinct TPS bulletin, or an explicitly expanded official
          // image list, is a fresh editorial event and MUST be reviewed.
          const incomingPhotos = [
            ...(Array.isArray(rawIncomingRecord.imageUrls) ? rawIncomingRecord.imageUrls : []),
            rawIncomingRecord.imageUrl,
          ].filter(Boolean)
          const publishedPhotos = new Set([
            ...(Array.isArray(matchingPublished?.imageUrls) ? matchingPublished.imageUrls : []),
            matchingPublished?.imageUrl,
          ].filter(Boolean))
          const newOfficialPhoto = Boolean(matchingPublished &&
            incomingPhotos.some(url => !publishedPhotos.has(url)))
          const differentOfficialUrl = Boolean(matchingPublished &&
            rawIncomingRecord.tpsReleaseUrl && matchingPublished.tpsReleaseUrl &&
            rawIncomingRecord.tpsReleaseUrl !== matchingPublished.tpsReleaseUrl)
          if (newOfficialPhoto && !meaningfulChanges.includes('officialTpsPhotos')) {
            meaningfulChanges.push('officialTpsPhotos')
          }
          if (differentOfficialUrl && !meaningfulChanges.includes('officialTpsRelease')) {
            meaningfulChanges.push('officialTpsRelease')
          }
          if (matchingPublished && !isResolve &&
              meaningfulChanges.length > 0 &&
              meaningfulChanges.every((field) => field === 'imageUrl') &&
              !newOfficialPhoto && !differentOfficialUrl) {
            skipped++
            return
          }


          // --------------------------------------------------
          // EXACT VERSION ALREADY HANDLED
          // --------------------------------------------------
          //
          // This key is content-based now. A new email timestamp
          // with identical content does not create a new version.
          //
          // --------------------------------------------------

          if (
            existingReviewIndex <
              0 &&
            (
              hasProcessedTpsVersion(
                rawIncomingRecord
              ) ||
              hasRejectedUnpublishedTpsIncident(
                rawIncomingRecord
              )
            )
          ) {
            skipped++


            return
          }


          // --------------------------------------------------
          // PUBLISHED + NO MEANINGFUL CHANGE
          // --------------------------------------------------

          if (
            matchingPublished &&
            !isResolve &&
            meaningfulChanges.length ===
              0
          ) {
            skipped++


            return
          }


          const existingReview =
            existingReviewIndex >=
              0
              ? nextTorontoReview[
                  existingReviewIndex
                ]
              : null


          const newsroomAction =
            isLocatedResolution
              ? 'resolve'
              : isResolve
                ? 'resolve'
                : matchingPublished
                  ? 'update'
                  : 'new'


          const comparisonRecord =
            matchingPublished ||
            existingReview ||
            null


          const stampedIncoming =
            stampIncomingOfficialRecord({
              incomingRecord:
                normalizePinRecord(
                  rawIncomingRecord
                ),

              previousRecord:
                comparisonRecord,

              meaningfulChange:
                Boolean(
                  matchingPublished &&
                  meaningfulChanges.length >
                    0
                ),
            })


          const normalized = {
            ...existingReview,
            ...stampedIncoming,

            id:
              existingReview?.id ||
              createAdminId(
                'news-review'
              ),

            city:
              'toronto',

            type:
              'news',

            active:
              false,

            origin:
              'tps-email',

            newsroomSource:
              'tps-email',

            newsroomAction,

            serverAction,

            previousRecord:
              matchingPublished ||
              existingReview?.previousRecord ||
              null,

            incomingRecord:
              stampedIncoming,

            changedFields:
              matchingPublished
                ? meaningfulChanges
                : [],

            newsroomVersion:
              getTpsRecordVersion(
                rawIncomingRecord
              ),

            imageUrl:
              normalizeSourceUrl(
                rawIncomingRecord.imageUrl ||
                existingReview?.imageUrl ||
                matchingPublished?.imageUrl ||
                ''
              ),

            reviewStatus:
              'pending',

            receivedAt:
              existingReview?.receivedAt ||
              stampedIncoming.firstSeenAt,
          }


          if (
            existingReviewIndex >=
              0
          ) {
            const previousFingerprint =
              existingReview.sourceFingerprint ||
              getNewsroomSourceFingerprint(
                existingReview.incomingRecord ||
                existingReview
              )


            const nextFingerprint =
              normalized.sourceFingerprint ||
              getNewsroomSourceFingerprint(
                normalized.incomingRecord ||
                normalized
              )


            nextTorontoReview[
              existingReviewIndex
            ] =
              normalized

            if ((officialNewerCaseRelease || differentOfficialUrl || newOfficialPhoto) && matchingPublished) {
              tpsSupersededPins.set(matchingPublished.id, matchingPublished)
            }


            if (
              previousFingerprint !==
                nextFingerprint ||
              existingReview.newsroomAction !==
                normalized.newsroomAction
            ) {
              if (
                newsroomAction ===
                  'update' ||
                newsroomAction ===
                  'resolve'
              ) {
                updated++
              }
              else {
                refreshed++
              }
            }
            else {
              refreshed++
            }


            return
          }


          if ((officialNewerCaseRelease || differentOfficialUrl || newOfficialPhoto) && matchingPublished) {
            tpsSupersededPins.set(matchingPublished.id, matchingPublished)
          }

          nextTorontoReview.unshift(
            normalized
          )


          if (
            newsroomAction ===
              'update' ||
            newsroomAction ===
              'resolve'
          ) {
            updated++
          }
          else {
            added++
          }
        }
      )


      if (
        publishedTouched
      ) {
        saveNewsItems(
          nextPublished
        )


        setAllNewsItems(
          nextPublished
        )
      }


      const nextAllReview = [
        ...nextTorontoReview,
        ...otherReview,
      ]


      saveNewsReviewItems(
        nextAllReview
      )


      setAllNewsReviewItems(
        nextAllReview
      )

      // Acknowledge and remove the prior map story only AFTER saving the
      // incoming release for editing. Failure to archive is logged; the
      // replacement stays pending and will not be auto-approved.
      for (const oldPin of tpsSupersededPins.values()) {
        const archived = await archiveNewsRecordOnServer(
          oldPin, 'superseded-by-pending-tps-release', { silent: true }
        )
        if (archived) {
          nextPublished = nextPublished.map((item) =>
            item.id === oldPin.id ? archived : item
          )
        } else {
          console.error('TPS REPLACEMENT: old pin archive failed:', oldPin.id)
        }
      }
      if (tpsSupersededPins.size > 0) {
        saveNewsItems(nextPublished)
        setAllNewsItems(nextPublished)
      }


      setTpsInboxResult({
        received:
          incoming.length,

        added,

        updated,

        refreshed,

        skipped,

        checkedAt:
          new Date()
            .toISOString(),
      })


      if (
        !silent
      ) {
        setTpsInboxError(
          ''
        )
      }
    }
    catch (
      error
    ) {
      console.error(
        'TPS NEWSROOM SYNC ERROR:',
        error
      )


      if (
        !silent
      ) {
        setTpsInboxError(
          error?.message ||
          'TPS newsroom sync failed.'
        )
      }
    }
    finally {
      if (
        !silent
      ) {
        setTpsInboxRunning(
          false
        )
      }
    }
  }


  // ==========================================================
  // PERSISTENT SERVER NEWSROOM
  // ==========================================================
  //
  // The browser no longer collects TTC / Fire / Police.
  //
  // The server does that independently and writes every NEW / UPDATE /
  // RESOLVE event to server/data/toronto-live-newsroom.json.
  //
  // Admin Room only pulls pending editorial work from that queue.
  //
  // ==========================================================

  async function acknowledgePersistentNewsroom({
    record,
    outcome,
  }) {
    const queueId =
      record?.serverQueueId ||
      (
        String(
          record?.id ||
          ''
        )
          .startsWith(
            'live-newsroom-'
          )
          ? record.id
          : ''
      )


    if (
      !queueId
    ) {
      return
    }


    try {
      await fetch(
        PERSISTENT_NEWSROOM_ACK_ENDPOINT,
        {
          method:
            'POST',

          headers: {
            'Content-Type':
              'application/json',

            Accept:
              'application/json',
          },

          body:
            JSON.stringify({
              ids: [
                queueId,
              ],

              outcome,

              record,
            }),
        }
      )
    }
    catch (
      error
    ) {
      console.warn(
        'PERSISTENT NEWSROOM ACK FAILED:',
        error
      )
    }
  }


  async function logPersistentNewsAction({
    action,
    record,
  }) {
    if (
      cityKey !==
        'toronto' ||
      tab !==
        'news' ||
      !record
    ) {
      return
    }


    try {
      await fetch(
        PERSISTENT_NEWSROOM_LOG_ENDPOINT,
        {
          method:
            'POST',

          headers: {
            'Content-Type':
              'application/json',

            Accept:
              'application/json',
          },

          body:
            JSON.stringify({
              action,
              record,
            }),
        }
      )
    }
    catch (
      error
    ) {
      console.warn(
        'PERSISTENT NEWS LEDGER LOG FAILED:',
        error
      )
    }
  }


  // ==========================================================
  // SERVER-OWNED PUBLISHED NEWS
  // ==========================================================
  //
  // Toronto NEWS is now canonical on the server.
  //
  // Browser storage remains as a local cache so the existing Admin Room
  // and map code can keep working while the public map is migrated.
  //
  // ==========================================================

  async function postPublishedNewsRecords(
    records
  ) {
    const normalizedRecords =
      (
        Array.isArray(
          records
        )
          ? records
          : [
              records,
            ]
      )
        .filter(
          Boolean
        )
        .map(
          normalizePinRecord
        )


    if (
      normalizedRecords.length ===
        0
    ) {
      return []
    }


    const response =
      await fetch(
        PUBLISHED_NEWS_UPSERT_ENDPOINT,
        {
          method:
            'POST',

          headers: {
            'Content-Type':
              'application/json',

            Accept:
              'application/json',
          },

          body:
            JSON.stringify({
              records:
                normalizedRecords,
            }),
        }
      )


    const payload =
      await response.json()


    if (
      !response.ok ||
      payload?.ok !==
        true
    ) {
      throw new Error(
        payload?.error ||
        (
          'Published NEWS save failed · ' +
          response.status
        )
      )
    }


    return (
      Array.isArray(
        payload.records
      )
        ? payload.records
            .map(
              normalizePinRecord
            )
        : normalizedRecords
    )
  }


  async function publishNewsRecordOnServer(
    record,
    {
      silent =
        false,
    } = {}
  ) {
    try {
      const records =
        await postPublishedNewsRecords(
          [
            record,
          ]
        )


      return (
        records[0] ||
        normalizePinRecord(
          record
        )
      )
    }
    catch (
      error
    ) {
      console.error(
        'PUBLISHED NEWS SERVER SAVE FAILED:',
        error
      )


      if (
        !silent
      ) {
        window.alert(
          'Could not save this NEWS pin to the server. Nothing was published. Please try again.'
        )
      }


      return null
    }
  }


  async function archiveNewsRecordOnServer(
    record,
    reason =
      'removed-from-live-map',
    {
      silent =
        false,
    } = {}
  ) {
    if (
      !record
    ) {
      return null
    }


    try {
      const response =
        await fetch(
          PUBLISHED_NEWS_ARCHIVE_ENDPOINT,
          {
            method:
              'POST',

            headers: {
              'Content-Type':
                'application/json',

              Accept:
                'application/json',
            },

            body:
              JSON.stringify({
                id:
                  record.id ||
                  '',

                externalId:
                  record.externalId ||
                  '',

                record,

                reason,
              }),
          }
        )


      const payload =
        await response.json()


      if (
        !response.ok ||
        payload?.ok !==
          true ||
        !payload?.record
      ) {
        throw new Error(
          payload?.error ||
          (
            'Published NEWS archive failed · ' +
            response.status
          )
        )
      }


      return normalizePinRecord(
        payload.record
      )
    }
    catch (
      error
    ) {
      console.error(
        'PUBLISHED NEWS SERVER ARCHIVE FAILED:',
        error
      )


      if (
        !silent
      ) {
        window.alert(
          'Could not update this NEWS pin on the server. The live map was not changed. Please try again.'
        )
      }


      return null
    }
  }


  async function refreshPublishedNewsFromServer({
    allowBootstrap =
      true,
  } = {}) {
    try {
      const response =
        await fetch(
          (
            PUBLISHED_NEWS_ENDPOINT +
            '?status=all'
          ),
          {
            method:
              'GET',

            headers: {
              Accept:
                'application/json',
            },
          }
        )


      const payload =
        await response.json()


      if (
        !response.ok ||
        payload?.ok !==
          true
      ) {
        throw new Error(
          payload?.error ||
          (
            'Published NEWS request failed · ' +
            response.status
          )
        )
      }


      let serverRecords =
        Array.isArray(
          payload.records
        )
          ? payload.records
              .map(
                normalizePinRecord
              )
          : []


      const latestLocal =
        getNewsItems()
          .map(
            normalizePinRecord
          )


      const localToronto =
        latestLocal.filter(
          (
            record
          ) =>
            belongsToCity(
              record,
              'toronto'
            )
        )


      const otherCities =
        latestLocal.filter(
          (
            record
          ) =>
            !belongsToCity(
              record,
              'toronto'
            )
        )


      // One-time migration:
      //
      // If the new server store is still empty, preserve the Toronto NEWS
      // already published in this browser by seeding the server with it.
      if (
        allowBootstrap &&
        serverRecords.length ===
          0 &&
        localToronto.length >
          0
      ) {
        serverRecords =
          await postPublishedNewsRecords(
            localToronto
          )
      }


      const nextAll = [
        ...serverRecords,
        ...otherCities,
      ]


      saveNewsItems(
        nextAll
      )


      setAllNewsItems(
        nextAll
      )


      return serverRecords
    }
    catch (
      error
    ) {
      console.warn(
        'PUBLISHED NEWS SERVER REFRESH FAILED:',
        error
      )


      return null
    }
  }


  // ==========================================================
  // TORONTO NEW · SERVER PERSISTENCE
  // ==========================================================
  //
  // Product-facing NEW contains only BUSINESS + COMMUNITY.
  //
  // BUSINESS uses /new/business.
  // COMMUNITY uses the existing /new/events store internally so no server
  // data migration is needed.
  //
  // Development, Sports and Real Estate are not loaded, published or shown.
  // Existing stored records are left untouched.
  //
  // ==========================================================

  function getPublishedNewEndpoints(
    subtype
  ) {
    if (
      subtype ===
        'business'
    ) {
      return {
        published:
          PUBLISHED_NEW_BUSINESS_ENDPOINT,

        upsert:
          PUBLISHED_NEW_BUSINESS_UPSERT_ENDPOINT,

        archive:
          PUBLISHED_NEW_BUSINESS_ARCHIVE_ENDPOINT,
      }
    }


    if (
      subtype ===
        'events'
    ) {
      return {
        published:
          PUBLISHED_NEW_EVENTS_ENDPOINT,

        upsert:
          PUBLISHED_NEW_EVENTS_UPSERT_ENDPOINT,

        archive:
          PUBLISHED_NEW_EVENTS_ARCHIVE_ENDPOINT,
      }
    }


    return null
  }


  async function fetchPublishedNewSubtype(
    subtype
  ) {
    const endpoints =
      getPublishedNewEndpoints(
        subtype
      )


    if (
      !endpoints
    ) {
      return []
    }


    const response =
      await fetch(
        (
          endpoints.published +
          '?status=all'
        ),
        {
          method:
            'GET',

          headers: {
            Accept:
              'application/json',
          },

          cache:
            'no-store',
        }
      )


    const payload =
      await response.json()


    if (
      !response.ok ||
      payload?.ok !==
        true
    ) {
      throw new Error(
        payload?.error ||
        (
          `Published NEW ${subtype} request failed · ` +
          response.status
        )
      )
    }


    return (
      Array.isArray(
        payload.records
      )
        ? payload.records
            .map(
              normalizePinRecord
            )
        : []
    )
  }


  async function fetchLegacyPublishedNew() {
    try {
      const response =
        await fetch(
          (
            LEGACY_PUBLISHED_NEW_ENDPOINT +
            '?status=all'
          ),
          {
            method:
              'GET',

            headers: {
              Accept:
                'application/json',
            },

            cache:
              'no-store',
          }
        )


      if (
        !response.ok
      ) {
        return []
      }


      const payload =
        await response.json()


      return (
        Array.isArray(
          payload?.records
        )
          ? payload.records
              .map(
                normalizePinRecord
              )
          : []
      )
    }
    catch {
      return []
    }
  }


  async function postPublishedNewRecords(
    records,
    subtype
  ) {
    const endpoints =
      getPublishedNewEndpoints(
        subtype
      )


    if (
      !endpoints
    ) {
      throw new Error(
        'Unsupported Toronto NEW subtype.'
      )
    }


    const normalizedRecords =
      (
        Array.isArray(
          records
        )
          ? records
          : [
              records,
            ]
      )
        .filter(
          Boolean
        )
        .map(
          (
            record
          ) =>
            normalizePinRecord({
              ...record,

              city:
                'toronto',

              type:
                'new',

              newType:
                subtype,
            })
        )


    if (
      normalizedRecords.length ===
        0
    ) {
      return []
    }


    const response =
      await fetch(
        endpoints.upsert,
        {
          method:
            'POST',

          headers: {
            'Content-Type':
              'application/json',

            Accept:
              'application/json',
          },

          body:
            JSON.stringify({
              records:
                normalizedRecords,
            }),
        }
      )


    const payload =
      await response.json()


    if (
      !response.ok ||
      payload?.ok !==
        true
    ) {
      throw new Error(
        payload?.error ||
        (
          `Published NEW ${subtype} save failed · ` +
          response.status
        )
      )
    }


    return (
      Array.isArray(
        payload.records
      )
        ? payload.records
            .map(
              (
                record
              ) =>
                normalizePinRecord({
                  ...record,

                  serverSyncPending:
                    false,
                })
            )
        : normalizedRecords
            .map(
              (
                record
              ) => ({
                ...record,

                serverSyncPending:
                  false,
              })
            )
    )
  }


  async function publishNewRecordOnServer(
    record,
    {
      silent =
        false,
    } = {}
  ) {
    const subtype =
      getNewServerSubtype(
        record
      )


    if (
      !subtype
    ) {
      return normalizePinRecord(
        record
      )
    }


    try {
      const records =
        await postPublishedNewRecords(
          [
            record,
          ],
          subtype
        )


      return (
        records[0] ||
        normalizePinRecord({
          ...record,

          newType:
            subtype,

          serverSyncPending:
            false,
        })
      )
    }
    catch (
      error
    ) {
      console.error(
        'PUBLISHED NEW SERVER SAVE FAILED:',
        error
      )


      if (
        !silent
      ) {
        window.alert(
          'This NEW item was saved in this browser, but the server copy could not be updated. Geographic will keep retrying automatically.'
        )
      }


      return null
    }
  }


  async function archiveNewRecordOnServer(
    record,
    reason =
      'removed-from-live-map',
    {
      silent =
        false,
    } = {}
  ) {
    if (
      !record
    ) {
      return null
    }


    const subtype =
      getNewServerSubtype(
        record
      )


    const endpoints =
      getPublishedNewEndpoints(
        subtype
      )


    if (
      !endpoints
    ) {
      return normalizePinRecord({
        ...record,

        active:
          false,
      })
    }


    try {
      const response =
        await fetch(
          endpoints.archive,
          {
            method:
              'POST',

            headers: {
              'Content-Type':
                'application/json',

              Accept:
                'application/json',
            },

            body:
              JSON.stringify({
                id:
                  record.id ||
                  '',

                externalId:
                  record.externalId ||
                  '',

                record,

                reason,
              }),
          }
        )


      const payload =
        await response.json()


      if (
        !response.ok ||
        payload?.ok !==
          true ||
        !payload?.record
      ) {
        throw new Error(
          payload?.error ||
          (
            `Published NEW ${subtype} archive failed · ` +
            response.status
          )
        )
      }


      return normalizePinRecord({
        ...payload.record,

        serverSyncPending:
          false,
      })
    }
    catch (
      error
    ) {
      console.error(
        'PUBLISHED NEW SERVER ARCHIVE FAILED:',
        error
      )


      if (
        !silent
      ) {
        window.alert(
          'This NEW item was changed in this browser, but the server copy could not be updated. Geographic will keep retrying automatically.'
        )
      }


      return null
    }
  }


  async function syncNewRecordForSave(
    record
  ) {
    const subtype =
      getNewServerSubtype(
        record
      )


    const preparedRecord =
      subtype ===
        'business' &&
      String(
        record?.status ||
        ''
      )
        .toLowerCase() ===
        'open' &&
      record?.expectedAt &&
      !record?.openedAt
        ? {
            ...record,

            newType:
              subtype,

            openedAt:
              record.expectedAt,
          }
        : {
            ...record,

            ...(subtype
              ? {
                  newType:
                    subtype,
                }
              : {}),
          }


    if (
      cityKey !==
        'toronto' ||
      !subtype
    ) {
      return normalizePinRecord(
        preparedRecord
      )
    }


    const serverRecord =
      await publishNewRecordOnServer(
        preparedRecord,
        {
          silent:
            true,
        }
      )


    if (
      serverRecord
    ) {
      return serverRecord
    }


    window.alert(
      'This NEW item was saved in this browser, but the Toronto NEW server copy could not be updated. It will retry automatically.'
    )


    return normalizePinRecord({
      ...preparedRecord,

      serverSyncPending:
        true,
    })
  }


  async function syncNewRecordForArchive(
    record,
    reason
  ) {
    const subtype =
      getNewServerSubtype(
        record
      )


    if (
      cityKey !==
        'toronto' ||
      !subtype
    ) {
      return normalizePinRecord({
        ...record,

        active:
          false,
      })
    }


    const serverRecord =
      await archiveNewRecordOnServer(
        record,
        reason,
        {
          silent:
            true,
        }
      )


    if (
      serverRecord
    ) {
      return serverRecord
    }


    window.alert(
      'This NEW item was changed in this browser, but the Toronto NEW server copy could not be updated. It will retry automatically.'
    )


    return normalizePinRecord({
      ...record,

      newType:
        subtype,

      active:
        false,

      serverSyncPending:
        true,
    })
  }


  async function refreshPublishedNewFromServer({
    allowMigration =
      true,
  } = {}) {
    try {
      let [
        serverBusiness,
        serverCommunity,
      ] =
        await Promise.all([
          fetchPublishedNewSubtype(
            'business'
          ),

          fetchPublishedNewSubtype(
            'events'
          ),
        ])


      const latestLocal =
        getNewItems()
          .map(
            normalizePinRecord
          )


      const localToronto =
        latestLocal.filter(
          (
            record
          ) =>
            belongsToCity(
              record,
              'toronto'
            )
        )


      const otherCities =
        latestLocal.filter(
          (
            record
          ) =>
            !belongsToCity(
              record,
              'toronto'
            )
        )


      let localManaged =
        localToronto.filter(
          (
            record
          ) =>
            Boolean(
              getNewServerSubtype(
                record
              )
            )
        )


      const localOther =
        localToronto.filter(
          (
            record
          ) =>
            !getNewServerSubtype(
              record
            )
        )


      const migrationComplete =
        torontoNewMigrationComplete()


      const serverBySubtype = {
        business:
          serverBusiness,

        events:
          serverCommunity,
      }


      const pushedKeys =
        new Set()


      for (
        const subtype of [
          'business',
          'events',
        ]
      ) {
        const localSubtype =
          localManaged.filter(
            (
              record
            ) =>
              getNewServerSubtype(
                record
              ) ===
              subtype
          )


        const serverSubtype =
          serverBySubtype[
            subtype
          ]


        const serverKeys =
          new Set(
            serverSubtype
              .map(
                newRecordIdentity
              )
              .filter(
                Boolean
              )
          )


        const recordsToPush =
          allowMigration &&
          !migrationComplete
            ? localSubtype
            : localSubtype.filter(
                (
                  record
                ) => {
                  const key =
                    newRecordIdentity(
                      record
                    )


                  return (
                    record.serverSyncPending ===
                      true ||
                    (
                      key &&
                      !serverKeys.has(
                        key
                      )
                    )
                  )
                }
              )


        if (
          recordsToPush.length >
            0
        ) {
          await postPublishedNewRecords(
            recordsToPush,
            subtype
          )


          recordsToPush.forEach(
            (
              record
            ) => {
              const key =
                newRecordIdentity(
                  record
                )


              if (
                key
              ) {
                pushedKeys.add(
                  key
                )
              }
            }
          )


          serverBySubtype[
            subtype
          ] =
            await fetchPublishedNewSubtype(
              subtype
            )
        }
      }


      if (
        allowMigration &&
        !migrationComplete
      ) {
        markTorontoNewMigrationComplete()
      }


      localManaged =
        localManaged.map(
          (
            record
          ) => {
            const key =
              newRecordIdentity(
                record
              )


            if (
              key &&
              pushedKeys.has(
                key
              )
            ) {
              return {
                ...record,

                serverSyncPending:
                  false,
              }
            }


            return record
          }
        )


      serverBusiness =
        serverBySubtype.business


      serverCommunity =
        serverBySubtype.events


      const mergedManaged =
        mergePublishedNewRecords(
          localManaged,
          [
            ...serverBusiness,
            ...serverCommunity,
          ]
        )


      const nextAll = [
        ...mergedManaged,
        ...localOther,
        ...otherCities,
      ]


      saveNewItems(
        nextAll
      )


      setAllNewItems(
        nextAll
      )


      return [
        ...serverBusiness,
        ...serverCommunity,
      ]
    }
    catch (
      error
    ) {
      console.warn(
        'PUBLISHED NEW SERVER REFRESH FAILED:',
        error
      )


      return null
    }
  }


  async function pullPersistentNewsroom({
    silent =
      false,
  } = {}) {
    try {
      const response =
        await fetch(
          PERSISTENT_NEWSROOM_PENDING_ENDPOINT,
          {
            method:
              'GET',

            headers: {
              Accept:
                'application/json',
            },
          }
        )


      if (
        !response.ok
      ) {
        throw new Error(
          (
            'Persistent newsroom request failed · ' +
            response.status
          )
        )
      }


      const payload =
        await response.json()


      // A malformed/partial 200 response is not an authoritative empty
      // newsroom. Never prune cached review cards on such a response.
      if (payload?.ok !== true || !Array.isArray(payload?.records)) {
        throw new Error('Persistent newsroom returned an invalid pending snapshot.')
      }

      const incoming =
        Array.isArray(
          payload?.records
        )
          ? payload.records
              .map(
                normalizePinRecord
              )
          : []


      const latestReview =
        getNewsReviewItems()
          .map(
            normalizePinRecord
          )


      const latestPublished =
        getNewsItems()
          .map(
            normalizePinRecord
          )


      const torontoReview =
        latestReview.filter(
          (
            record
          ) =>
            belongsToCity(
              record,
              'toronto'
            )
        )


      const otherReview =
        latestReview.filter(
          (
            record
          ) =>
            !belongsToCity(
              record,
              'toronto'
            )
        )


      // Retroactive Fire call-type rejection. Only four named official CAD
      // incident classifications are excluded; preserve all Fire escalation
      // acknowledgements and every other newsroom source unchanged.
      for (const record of torontoReview) {
        if (isExcludedTorontoFireCall(record)) {
          markScraperRecordProcessed(record, 'rejected')
        }
      }

      // Keep the normal TTC reconciliation; remove only excluded cached
      // Fire calls once the server has returned a valid pending snapshot.
      let nextTorontoReview = keepOnlyServerPendingTtcReviews(
        torontoReview.filter((record) => !isExcludedTorontoFireCall(record)),
        incoming.filter((record) => !isExcludedTorontoFireCall(record))
      )


      // Persistent TPS queue is authoritative for server-backed cards.
      const pendingTpsIds = new Set(incoming.filter(isTpsNewsroomRecord).map(r=>r.serverQueueId || r.id))
      nextTorontoReview = nextTorontoReview.filter(r=>!isTpsNewsroomRecord(r) || !r.serverQueueId || pendingTpsIds.has(r.serverQueueId))

      // Prune only stale local TPS review cards; NEVER touch public records.
      // The later release must already be approved and have a comparable date.
      nextTorontoReview = nextTorontoReview.filter((review) => {
        if (!isTpsNewsroomRecord(review) ||
            getNewsroomAction(review) === 'resolve') return true
        const reviewDate = tpsOfficialReleaseDateMs(review)
        if (!Number.isFinite(reviewDate)) return true
        const newerServerPending = incoming.some((newer) => {
          if (!isTpsNewsroomRecord(newer) ||
              getNewsroomAction(newer) === 'resolve' ||
              !sameTpsCase(review, newer)) return false
          const date = tpsOfficialReleaseDateMs(newer)
          return Number.isFinite(date) && date > reviewDate
        })
        if (newerServerPending) return false
        return !latestPublished.some((published) => {
          if (!isTpsNewsroomRecord(published) ||
              !sameTpsCase(review, published) ||
              published.active === false) return false
          const date = tpsOfficialReleaseDateMs(published)
          return Number.isFinite(date) && date > reviewDate
        })
      })


      const autoAck = []
      const autoRejectFire = []


      incoming.forEach(
        (
          serverRecord
        ) => {
          if (
            !serverRecord ||
            serverRecord.city !==
              'toronto' ||
            serverRecord.type !==
              'news'
          ) {
            return
          }


          const queueId =
            serverRecord.serverQueueId ||
            serverRecord.id


          // A pre-existing server queue may still contain these four CAD
          // types, even after the incoming Fire feed was filtered. Reject
          // the specific Fire card without touching any real fire UPDATE.
          if (isExcludedTorontoFireCall(serverRecord)) {
            if (queueId) autoRejectFire.push(queueId)
            return
          }


          if (
            isTpsNewsroomRecord(
              serverRecord
            ) && serverRecord.resolutionReason !== 'police-auto-arrest-update' &&
            (
              hasProcessedTpsVersion(
                serverRecord
              ) ||
              hasRejectedUnpublishedTpsIncident(
                serverRecord
              )
            )
          ) {
            return
          }


          const action =
            getNewsroomAction(
              serverRecord
            )


          // A newer APPROVED TPS case already supersedes this release.
          // Ignore only the old queue card; do not archive or alter its pin.
          if (isTpsNewsroomRecord(serverRecord) && action !== 'resolve') {
            const incomingTime = tpsOfficialReleaseDateMs(serverRecord)
            if (Number.isFinite(incomingTime) &&
                latestPublished.some((published) => {
                  if (!isTpsNewsroomRecord(published) ||
                      published.active === false ||
                      !sameTpsCase(published, serverRecord)) return false
                  const publishedTime = tpsOfficialReleaseDateMs(published)
                  return Number.isFinite(publishedTime) &&
                    publishedTime > incomingTime
                })) {
              // Mark ONLY the superseded pending release as handled.
              // The public pin is not altered by this acknowledgement.
              autoAck.push(queueId)
              return
            }
          }


          const externalId =
            String(
              serverRecord.externalId ||
              ''
            )
              .trim()


          const matchingPublished =
            externalId
              ? latestPublished.find(
                  (
                    record
                  ) =>
                    String(
                      record?.externalId ||
                      ''
                    ) ===
                    externalId
                ) ||
                null
              : null


          // The persistent server was introduced after some TTC / Fire
          // pins may already have been approved in browser storage.
          //
          // Reconcile those initial server NEW cards automatically instead
          // of asking the editor to publish the same pin twice.
          if (
            action === 'new' &&
            matchingPublished &&
            !isTpsNewsroomRecord(serverRecord)
          ) {
            // Existing migration behaviour for TTC and Fire ONLY.
            autoAck.push(queueId)
            return
          }

          // NEVER auto-acknowledge a TPS story based on case ID, title,
          // attachment or browser publication state. Server owns TPS
          // deduplication; approval of distinct bulletins is manual.


          // A server RESOLVE for something that is not public is stale
          // editorial work. There is nothing for the editor to remove.
          if (
            action ===
              'resolve' &&
            !matchingPublished &&
            !(isTpsNewsroomRecord(serverRecord) &&
              (serverRecord.policeRemovalAcknowledgement === true ||
                serverRecord.resolutionReason === 'police-wanted-suspect-arrested'))
          ) {
            autoAck.push(
              queueId
            )


            nextTorontoReview =
              nextTorontoReview.filter(
                (
                  record
                ) =>
                  !(
                    record.externalId ===
                      externalId &&
                    getNewsroomAction(
                      record
                    ) ===
                      'new'
                  )
              )


            return
          }


          const normalized = {
            ...serverRecord,

            id:
              queueId,

            serverQueueId:
              queueId,

            city:
              'toronto',

            type:
              'news',

            active:
              false,

            reviewStatus:
              'pending',

            newsroomAction:
              action,
          }


          const existingByQueue =
            nextTorontoReview.findIndex(
              (
                record
              ) =>
                (
                  record.serverQueueId ||
                  record.id
                ) ===
                queueId
            )


          if (
            existingByQueue >=
              0
          ) {
            nextTorontoReview[
              existingByQueue
            ] =
              normalized


            return
          }


          // One current pending card per source incident / action.
          //
          // This prevents an older local browser-poll card from sitting
          // beside the authoritative persistent server card.
          nextTorontoReview =
            nextTorontoReview.filter(
              (
                record
              ) =>
                !(
                  externalId &&
                  String(
                    record.externalId ||
                    ''
                  ) ===
                    externalId &&
                  getNewsroomAction(
                    record
                  ) ===
                    action
                )
            )


          nextTorontoReview.unshift(
            normalized
          )
        }
      )


      // Local browser reviews can predate the persistent queue. Match the
      // official TPS bulletin, NOT just the case or the attachment URL.
      // Keep the server-backed card and the best available photograph.
      const mergedTpsReviews = []
      for (const review of nextTorontoReview) {
        if (!isTpsNewsroomRecord(review) ||
            getNewsroomAction(review) === 'resolve') {
          mergedTpsReviews.push(review)
          continue
        }
        const duplicateAt = mergedTpsReviews.findIndex((candidate) =>
          isTpsNewsroomRecord(candidate) &&
          getNewsroomAction(candidate) !== 'resolve' &&
          sameTpsRelease(candidate, review)
        )
        if (duplicateAt < 0) {
          mergedTpsReviews.push(review)
          continue
        }
        const previous = mergedTpsReviews[duplicateAt]
        const previousIsServer = Boolean(previous.serverQueueId)
        const reviewIsServer = Boolean(review.serverQueueId)
        const preferred = reviewIsServer && !previousIsServer ? review : previous
        const photo = previous.imageUrl || review.imageUrl || ''
        mergedTpsReviews[duplicateAt] = {
          ...preferred,
          imageUrl: preferred.imageUrl || photo,
        }
      }

      const nextAllReview = [
        ...mergedTpsReviews,
        ...otherReview,
      ]


      saveNewsReviewItems(
        nextAllReview
      )


      setAllNewsReviewItems(
        nextAllReview
      )


      if (autoRejectFire.length > 0) {
        try {
          const response = await fetch(PERSISTENT_NEWSROOM_ACK_ENDPOINT, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              ids: autoRejectFire,
              outcome: 'auto-rejected-fire-call-type',
            }),
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
        } catch (error) {
          console.warn('TORONTO FIRE · SERVER AUTO-REJECT FAILED:', error)
        }
      }


      if (
        autoAck.length >
          0
      ) {
        try {
          await fetch(
            PERSISTENT_NEWSROOM_ACK_ENDPOINT,
            {
              method:
                'POST',

              headers: {
                'Content-Type':
                  'application/json',

                Accept:
                  'application/json',
              },

              body:
                JSON.stringify({
                  ids:
                    autoAck,

                  outcome:
                    'already-published',
                }),
            }
          )
        }
        catch (
          error
        ) {
          console.warn(
            'PERSISTENT NEWSROOM AUTO ACK FAILED:',
            error
          )
        }
      }


      if (
        !silent
      ) {
        setTpsInboxResult({
          received:
            incoming.length,

          added:
            incoming.filter(
              (
                record
              ) =>
                getNewsroomAction(
                  record
                ) ===
                  'new'
            )
              .length,

          updated:
            incoming.filter(
              (
                record
              ) =>
                getNewsroomAction(
                  record
                ) ===
                  'update' ||
                getNewsroomAction(
                  record
                ) ===
                  'resolve'
            )
              .length,

          refreshed:
            0,

          skipped:
            autoAck.length,

          checkedAt:
            new Date()
              .toISOString(),
        })
      }


      return payload
    }
    catch (
      error
    ) {
      console.error(
        'PERSISTENT NEWSROOM PULL ERROR:',
        error
      )


      if (
        !silent
      ) {
        setTpsInboxError(
          error?.message ||
          'Persistent newsroom sync failed.'
        )
      }


      return null
    }
  }


  useEffect(
    () => {
      if (
        !adminStorePersistenceReady
      ) {
        return
      }


      let disposed =
        false


      async function pull() {
        if (
          disposed
        ) {
          return
        }


        await refreshPublishedNewsFromServer({
          allowBootstrap:
            true,
        })


        if (
          disposed
        ) {
          return
        }


        await pullPersistentNewsroom({
          silent:
            true,
        })
      }


      pull()


      const intervalId =
        window.setInterval(
          pull,
          PERSISTENT_NEWSROOM_PULL_MS
        )


      return () => {
        disposed =
          true


        window.clearInterval(
          intervalId
        )
      }
    },
    [
      adminStorePersistenceReady,
    ]
  )

  // ==========================================================
  // TORONTO NEW · BACKGROUND SERVER SYNC
  // ==========================================================

  useEffect(
    () => {
      if (
        !adminStorePersistenceReady
      ) {
        return
      }


      let disposed =
        false


      async function pullNew() {
        if (
          disposed
        ) {
          return
        }


        await refreshPublishedNewFromServer({
          allowMigration:
            true,
        })
      }


      pullNew()


      const intervalId =
        window.setInterval(
          pullNew,
          PUBLISHED_NEW_PULL_MS
        )


      return () => {
        disposed =
          true


        window.clearInterval(
          intervalId
        )
      }
    },
    [
      adminStorePersistenceReady,
    ]
  )

  // ==========================================================
  // SYNC OFFICIAL TORONTO NEWS SOURCES
  // ==========================================================
  //
  // One control for the editor:
  //
  //   POLICE  → TPS inbox
  //   FIRE    → official active incidents
  //   TRANSIT → TTC GTFS-RT
  //
  // Keep the underlying pipelines separate; this is only a cleaner
  // Admin Room control.
  //
  // ==========================================================

  async function syncOfficialTorontoNews() {
    if (
      !adminStorePersistenceReady ||
      cityKey !==
        'toronto' ||
      tab !==
        'news' ||
      tpsInboxRunning
    ) {
      return
    }


    setTpsInboxRunning(
      true
    )


    setTpsInboxError(
      ''
    )


    try {
      const response =
        await fetch(
          PERSISTENT_NEWSROOM_SYNC_ENDPOINT,
          {
            method:
              'POST',

            headers: {
              Accept:
                'application/json',
            },
          }
        )


      if (
        !response.ok
      ) {
        throw new Error(
          (
            'Background newsroom sync failed · ' +
            response.status
          )
        )
      }


      const syncResult = await response.json()


      await refreshPublishedNewsFromServer({
        allowBootstrap:
          true,
      })


      await pullPersistentNewsroom()


      // The server can return HTTP 200 when TTC fails because it syncs
      // Fire and TTC independently. Surface that error instead of
      // reporting a misleading successful refresh of the TTC queue.
      if (syncResult?.ttc?.error) {
        throw new Error('TTC newsroom sync failed: ' + syncResult.ttc.error)
      }
      if (syncResult?.running === true) {
        throw new Error('Newsroom sync is still running; please retry shortly.')
      }
    }
    catch (
      error
    ) {
      console.error(
        'BACKGROUND NEWSROOM MANUAL SYNC ERROR:',
        error
      )


      setTpsInboxError(
        error?.message ||
        'Background newsroom sync failed.'
      )
    }
    finally {
      setTpsInboxRunning(
        false
      )
    }
  }


  // ==========================================================
  // SCRAPER
  // ==========================================================

  async function updateCurrentCity() {
    if (
      !adminStorePersistenceReady ||
      scraperRunning ||
      !scraperAvailable
    ) {
      return
    }


    setScraperRunning(
      true
    )


    setScraperError(
      ''
    )


    setScraperResult(
      null
    )


    try {
      const result =
        await runCityScraper({
          cityKey,

          type:
            tab,
        })


      setAllNewsReviewItems(
        getNewsReviewItems()
          .map(
            normalizePinRecord
          )
      )


      setAllNewReviewItems(
        getNewReviewItems()
          .map(
            normalizePinRecord
          )
      )


      setScraperResult(
        result
      )
    } catch (
      error
    ) {
      console.error(
        'CITY SCRAPER ERROR:',
        error
      )


      setScraperError(
        error?.message ||
        `${city.name} scraper failed.`
      )
    } finally {
      setScraperRunning(
        false
      )
    }
  }


  // ==========================================================
  // CHANGE CITY
  // ==========================================================

  function changeCity(
    nextCityKey
  ) {
    if (
      !CITIES[
        nextCityKey
      ]
    ) {
      return
    }


    setScraperResult(
      null
    )


    setScraperError(
      ''
    )


    setReviewRange(
      '30'
    )


    setNewsroomSourceFilter(
      'all'
    )


    setNewsroomActionFilter(
      'all'
    )


    setPublishedNewsSourceFilter(
      'all'
    )


    setPublishedNewsStatusFilter(
      'live'
    )


    setPublishedNewsSort(
      'activity'
    )


    setPublishedNewsSearch(
      ''
    )


    setNewTypeFilter(
      'all'
    )


    setNewStatusFilter(
      'all'
    )


    setRecordsPanel(
      tab ===
      'historic'
        ? 'published'
        : 'review'
    )


    setCityKey(
      nextCityKey
    )


    setEditingId(
      null
    )


    setEditingReviewId(
      null
    )


    setDraft(
      makeDraft(
        tab,
        nextCityKey
      )
    )
  }


  // ==========================================================
  // CHANGE TAB
  // ==========================================================

  function changeTab(
    nextTab
  ) {
    setScraperResult(
      null
    )


    setScraperError(
      ''
    )


    setReviewRange(
      '30'
    )


    setNewsroomSourceFilter(
      'all'
    )


    setNewsroomActionFilter(
      'all'
    )


    setPublishedNewsSourceFilter(
      'all'
    )


    setPublishedNewsStatusFilter(
      'live'
    )


    setPublishedNewsSort(
      'activity'
    )


    setPublishedNewsSearch(
      ''
    )


    setNewTypeFilter(
      'all'
    )


    setNewStatusFilter(
      'all'
    )


    setRecordsPanel(
      nextTab ===
      'historic'
        ? 'published'
        : 'review'
    )


    if (
      nextTab ===
      'historic'
    ) {
      setHistoricRecordFilter(
        'drafts'
      )
    }


    setTab(
      nextTab
    )


    setEditingId(
      null
    )


    setEditingReviewId(
      null
    )


    setDraft(
      makeDraft(
        nextTab,
        cityKey
      )
    )
  }


  // ==========================================================
  // DRAFT
  // ==========================================================

  function updateDraft(
    field,
    value
  ) {
    setDraft(
      (
        current
      ) => ({
        ...current,

        [field]:
          value,
      })
    )
  }


  function toggleHistoricLayerMembership(
    layerId
  ) {
    const target =
      String(
        layerId ||
        ''
      )
        .trim()


    if (
      !target
    ) {
      return
    }


    const targetLayer =
      cityHistoricLayers.find(
        (layer) =>
          layer.id ===
            target
      ) ||
      null


    if (
      !targetLayer
    ) {
      return
    }


    const currentMembershipIds =
      getHistoricMembershipLayerIds(
        draft
      )


    if (
      currentMembershipIds.includes(
        target
      ) &&
      currentMembershipIds.length <=
        1
    ) {
      window.alert(
        'A Historic pin must appear in at least one layer. Check another layer first, or use DELETE PIN EVERYWHERE to remove the pin completely.'
      )


      return
    }


    setDraft(
      (current) => {
        const membershipIds =
          getHistoricMembershipLayerIds(
            current
          )


        const isAssigned =
          membershipIds.includes(
            target
          )


        if (
          !isAssigned
        ) {
          if (
            !current.historicLayerId
          ) {
            return {
              ...current,

              historicLayerId:
                target,

              historicCategoryId:
                targetLayer.categoryId ||
                '',

              additionalHistoricLayerIds:
                normalizeHistoricAdditionalLayerIds(
                  current.additionalHistoricLayerIds,
                  target
                ),
            }
          }


          return {
            ...current,

            additionalHistoricLayerIds:
              normalizeHistoricAdditionalLayerIds(
                [
                  ...normalizeHistoricAdditionalLayerIds(
                    current.additionalHistoricLayerIds,
                    current.historicLayerId
                  ),
                  target,
                ],
                current.historicLayerId
              ),
          }
        }


        const remainingIds =
          membershipIds.filter(
            (id) =>
              id !==
                target
          )


        if (
          target ===
            current.historicLayerId
        ) {
          const nextPrimaryId =
            remainingIds[0] ||
            ''


          const nextPrimaryLayer =
            cityHistoricLayers.find(
              (layer) =>
                layer.id ===
                  nextPrimaryId
            ) ||
            null


          return {
            ...current,

            historicLayerId:
              nextPrimaryId,

            historicCategoryId:
              nextPrimaryLayer?.categoryId ||
              '',

            additionalHistoricLayerIds:
              remainingIds.filter(
                (id) =>
                  id !==
                    nextPrimaryId
              ),
          }
        }


        return {
          ...current,

          additionalHistoricLayerIds:
            normalizeHistoricAdditionalLayerIds(
              current.additionalHistoricLayerIds,
              current.historicLayerId
            )
              .filter(
                (id) =>
                  id !==
                    target
              ),
        }
      }
    )
  }



  function resetDraft() {
    setEditingId(
      null
    )


    setEditingReviewId(
      null
    )


    setDraft(
      makeDraft(
        tab,
        cityKey
      )
    )
  }


  // ==========================================================
  // HISTORIC ISSUES
  // ==========================================================

  function updateHistoricIssueDraft(
    field,
    value
  ) {
    setHistoricIssueDraft(
      (
        current
      ) => ({
        ...current,

        [field]:
          value,
      })
    )
  }


  function startNewHistoricIssue() {
    setHistoricIssueEditingId(
      ''
    )


    setHistoricIssueNewSectionTitle(
      ''
    )


    setHistoricIssueDraft({
      ...makeHistoricIssueDraft(
        cityKey
      ),

      number:
        getNextHistoricIssueNumber({
          issues:
            historicIssues,

          cityKey,
        }),
    })


    setHistoricIssueEditorOpen(
      true
    )
  }


  function startEditHistoricIssue() {
    if (
      !selectedHistoricIssue
    ) {
      return
    }


    setHistoricIssueEditingId(
      selectedHistoricIssue.id
    )


    setHistoricIssueNewSectionTitle(
      ''
    )


    setHistoricIssueDraft({
      ...makeHistoricIssueDraft(
        cityKey
      ),

      ...selectedHistoricIssue,

      city:
        cityKey,

      sections:
        getHistoricIssueSections({
          issue:
            selectedHistoricIssue,

          records:
            selectedHistoricIssueRecords,
        }),
    })


    setHistoricIssueEditorOpen(
      true
    )
  }


  function cancelHistoricIssueEdit() {
    setHistoricIssueEditorOpen(
      false
    )


    setHistoricIssueEditingId(
      ''
    )


    setHistoricIssueNewSectionTitle(
      ''
    )


    setHistoricIssueDraft(
      makeHistoricIssueDraft(
        cityKey
      )
    )
  }


  function addHistoricIssueSection() {
    const title =
      String(
        historicIssueNewSectionTitle ||
        ''
      )
        .trim()


    if (
      !title
    ) {
      return
    }


    setHistoricIssueDraft(
      (
        current
      ) => {
        const sections =
          normalizeHistoricIssueSections(
            current.sections
          )


        return {
          ...current,

          sections: [
            ...sections,
            {
              id:
                createHistoricIssueSectionId({
                  title,
                  sections,
                }),

              title,
            },
          ],
        }
      }
    )


    setHistoricIssueNewSectionTitle(
      ''
    )
  }


  function updateHistoricIssueSectionTitle(
    sectionId,
    title
  ) {
    setHistoricIssueDraft(
      (
        current
      ) => ({
        ...current,

        sections:
          normalizeHistoricIssueSections(
            current.sections
          )
            .map(
              (
                section
              ) =>
                section.id ===
                  sectionId
                  ? {
                      ...section,

                      title,
                    }
                  : section
            ),
      })
    )
  }


  function moveHistoricIssueSection(
    sectionId,
    direction
  ) {
    setHistoricIssueDraft(
      (
        current
      ) => {
        const sections =
          normalizeHistoricIssueSections(
            current.sections
          )


        const index =
          sections.findIndex(
            (section) =>
              section.id ===
              sectionId
          )


        const nextIndex =
          index +
          direction


        if (
          index <
            0 ||
          nextIndex <
            0 ||
          nextIndex >=
            sections.length
        ) {
          return current
        }


        const nextSections =
          [
            ...sections,
          ]


        const [
          moved,
        ] =
          nextSections.splice(
            index,
            1
          )


        nextSections.splice(
          nextIndex,
          0,
          moved
        )


        return {
          ...current,

          sections:
            nextSections,
        }
      }
    )
  }


  function removeHistoricIssueSection(
    sectionId
  ) {
    const assignedCount =
      historicIssueEditingId
        ? selectedHistoricIssueRecords.filter(
            (record) =>
              record.issueSection ===
              sectionId
          )
            .length
        : 0


    if (
      assignedCount >
        0
    ) {
      window.alert(
        (
          `${assignedCount} ` +
          (
            assignedCount ===
              1
              ? 'story is'
              : 'stories are'
          ) +
          ' assigned to this section. Move them to another section first.'
        )
      )


      return
    }


    setHistoricIssueDraft(
      (
        current
      ) => ({
        ...current,

        sections:
          normalizeHistoricIssueSections(
            current.sections
          )
            .filter(
              (section) =>
                section.id !==
                sectionId
            ),
      })
    )
  }


  function saveHistoricIssue() {
    const number =
      String(
        historicIssueDraft.number ||
        ''
      )
        .trim()


    const title =
      String(
        historicIssueDraft.title ||
        ''
      )
        .trim()


    if (
      !number
    ) {
      window.alert(
        'Add an issue number first.'
      )


      return
    }


    if (
      !title
    ) {
      window.alert(
        'Add an issue title first.'
      )


      return
    }


    const duplicateNumber =
      historicIssues.some(
        (issue) =>
          belongsToCity(
            issue,
            cityKey
          ) &&
          issue.id !==
            historicIssueEditingId &&
          String(
            issue.number ||
            ''
          )
            .trim()
            .toLowerCase() ===
          number.toLowerCase()
      )


    if (
      duplicateNumber
    ) {
      window.alert(
        `Historic ${number} already exists.`
      )


      return
    }


    const now =
      new Date()
        .toISOString()


    const existing =
      historicIssueEditingId
        ? (
            historicIssues.find(
              (issue) =>
                issue.id ===
                historicIssueEditingId
            ) ||
            null
          )
        : null


    const requestedStatus =
      [
        'draft',
        'ready',
        'published',
        'archived',
      ]
        .includes(
          historicIssueDraft.status
        )
        ? historicIssueDraft.status
        : 'draft'


    if (
      existing?.status ===
        'published' &&
      requestedStatus !==
        'published'
    ) {
      window.alert(
        'Use UNPUBLISH ISSUE to take a published issue offline.'
      )


      return
    }


    if (
      existing?.status !==
        'published' &&
      requestedStatus ===
        'published'
    ) {
      window.alert(
        'Use PUBLISH ISSUE to publish the issue and its stories.'
      )


      return
    }


    const status =
      existing?.status ===
        'published'
        ? 'published'
        : requestedStatus


    const nextIssue = {
      ...makeHistoricIssueDraft(
        cityKey
      ),

      ...existing,
      ...historicIssueDraft,

      id:
        existing?.id ||
        createAdminId(
          'historic-issue'
        ),

      city:
        cityKey,

      number,

      title,

      subtitle:
        String(
          historicIssueDraft.subtitle ||
          ''
        )
          .trim(),

      description:
        String(
          historicIssueDraft.description ||
          ''
        )
          .trim(),

      sections:
        normalizeHistoricIssueSections(
          historicIssueDraft.sections
        ),

      coverImageUrl:
        normalizeSourceUrl(
          historicIssueDraft.coverImageUrl
        ),

      publicationDate:
        String(
          historicIssueDraft.publicationDate ||
          ''
        )
          .trim(),

      status,

      createdAt:
        existing?.createdAt ||
        historicIssueDraft.createdAt ||
        now,

      updatedAt:
        now,
    }


    setHistoricIssues(
      (
        current
      ) => {
        const existingIndex =
          current.findIndex(
            (issue) =>
              issue.id ===
              nextIssue.id
          )


        if (
          existingIndex >=
          0
        ) {
          return current.map(
            (
              issue,
              index
            ) =>
              index ===
                existingIndex
                ? nextIssue
                : issue
          )
        }


        return [
          nextIssue,
          ...current,
        ]
      }
    )


    setSelectedHistoricIssueId(
      nextIssue.id
    )


    if (
      tab ===
      'historic'
    ) {
      setDraft(
        (
          current
        ) => {
          if (
            editingId &&
            Array.isArray(
              current.issueIds
            ) &&
            current.issueIds.length >
              0
          ) {
            return current
          }


          return {
            ...current,

            issueIds: [
              nextIssue.id,
            ],
          }
        }
      )
    }


    setHistoricIssueEditorOpen(
      false
    )


    setHistoricIssueEditingId(
      ''
    )
  }


  function publishHistoricIssue() {
    if (
      !selectedHistoricIssue
    ) {
      return
    }


    if (
      selectedHistoricIssueRecords.length ===
      0
    ) {
      window.alert(
        'Add at least one Historic entry to this issue before publishing it.'
      )


      return
    }


    const confirmed =
      window.confirm(
        (
          `Publish HISTORIC ${selectedHistoricIssue.number} · ` +
          `${selectedHistoricIssue.title}? ` +
          `${selectedHistoricIssueRecords.length} ` +
          (
            selectedHistoricIssueRecords.length ===
              1
              ? 'entry'
              : 'entries'
          ) +
          ' will become public.'
        )
      )


    if (
      !confirmed
    ) {
      return
    }


    const now =
      new Date()
        .toISOString()


    const nextIssues =
      historicIssues.map(
        (
          issue
        ) =>
          issue.id ===
            selectedHistoricIssue.id
            ? {
                ...issue,

                status:
                  'published',

                publicationDate:
                  issue.publicationDate ||
                  today(),

                firstPublishedAt:
                  issue.firstPublishedAt ||
                  issue.publishedAt ||
                  now,

                publishedAt:
                  now,

                unpublishedAt:
                  '',

                updatedAt:
                  now,
              }
            : issue
      )


    const latestHistoricItems =
      getHistoricItems()
        .map(
          normalizeHistoricRecord
        )


    const nextHistoricItems =
      latestHistoricItems.map(
        (
          record
        ) => {
          const inIssue =
            belongsToCity(
              record,
              cityKey
            ) &&
            Array.isArray(
              record.issueIds
            ) &&
            record.issueIds.includes(
              selectedHistoricIssue.id
            )


          if (
            !inIssue
          ) {
            return record
          }


          return {
            ...record,

            active:
              true,

            historicIssuePublishedAt:
              now,

            historicIssueUnpublishedAt:
              '',
          }
        }
      )


    setHistoricIssues(
      nextIssues
    )


    setAllHistoricItems(
      nextHistoricItems
    )


    saveHistoricItems(
      nextHistoricItems
    )


    setDraft(
      (
        current
      ) => {
        const inIssue =
          Array.isArray(
            current.issueIds
          ) &&
          current.issueIds.includes(
            selectedHistoricIssue.id
          )


        return inIssue
          ? {
              ...current,

              active:
                true,
            }
          : current
      }
    )


    setHistoricRecordFilter(
      'published'
    )


    setRecordsPanel(
      'published'
    )
  }


  function unpublishHistoricIssue() {
    if (
      !selectedHistoricIssue
    ) {
      return
    }


    const confirmed =
      window.confirm(
        (
          `Unpublish HISTORIC ${selectedHistoricIssue.number} · ` +
          `${selectedHistoricIssue.title}? ` +
          'Its stories will be removed from the public Historic map.'
        )
      )


    if (
      !confirmed
    ) {
      return
    }


    const now =
      new Date()
        .toISOString()


    const nextIssues =
      historicIssues.map(
        (
          issue
        ) =>
          issue.id ===
            selectedHistoricIssue.id
            ? {
                ...issue,

                status:
                  'ready',

                unpublishedAt:
                  now,

                updatedAt:
                  now,
              }
            : issue
      )


    const publishedIssueIds =
      new Set(
        nextIssues
          .filter(
            (
              issue
            ) =>
              issue.status ===
              'published'
          )
          .map(
            (
              issue
            ) =>
              issue.id
          )
      )


    const latestHistoricItems =
      getHistoricItems()
        .map(
          normalizeHistoricRecord
        )


    const nextHistoricItems =
      latestHistoricItems.map(
        (
          record
        ) => {
          const issueIds =
            Array.isArray(
              record.issueIds
            )
              ? record.issueIds
              : []


          const inIssue =
            belongsToCity(
              record,
              cityKey
            ) &&
            issueIds.includes(
              selectedHistoricIssue.id
            )


          if (
            !inIssue
          ) {
            return record
          }


          const remainsPublishedElsewhere =
            issueIds.some(
              (
                issueId
              ) =>
                issueId !==
                  selectedHistoricIssue.id &&
                publishedIssueIds.has(
                  issueId
                )
            )


          return {
            ...record,

            active:
              remainsPublishedElsewhere,

            historicIssueUnpublishedAt:
              now,
          }
        }
      )


    setHistoricIssues(
      nextIssues
    )


    setAllHistoricItems(
      nextHistoricItems
    )


    saveHistoricItems(
      nextHistoricItems
    )


    setDraft(
      (
        current
      ) => {
        const issueIds =
          Array.isArray(
            current.issueIds
          )
            ? current.issueIds
            : []


        if (
          !issueIds.includes(
            selectedHistoricIssue.id
          )
        ) {
          return current
        }


        const remainsPublishedElsewhere =
          issueIds.some(
            (
              issueId
            ) =>
              issueId !==
                selectedHistoricIssue.id &&
              publishedIssueIds.has(
                issueId
              )
          )


        return {
          ...current,

          active:
            remainsPublishedElsewhere,
        }
      }
    )


    setHistoricRecordFilter(
      'drafts'
    )


    setRecordsPanel(
      'published'
    )
  }


  function deleteHistoricIssue() {
    if (
      !selectedHistoricIssue
    ) {
      return
    }


    if (
      cityHistoricIssues.length <=
      1
    ) {
      window.alert(
        'Create another Historic issue before deleting the last issue.'
      )


      return
    }


    if (
      selectedHistoricIssueRecords.length >
      0
    ) {
      window.alert(
        (
          `Historic ${selectedHistoricIssue.number} still has ` +
          `${selectedHistoricIssueRecords.length} entr` +
          (
            selectedHistoricIssueRecords.length ===
              1
              ? 'y'
              : 'ies'
          ) +
          '. Reassign or remove those entries first.'
        )
      )


      return
    }


    const confirmed =
      window.confirm(
        (
          `Delete HISTORIC ${selectedHistoricIssue.number} · ` +
          `${selectedHistoricIssue.title}?`
        )
      )


    if (
      !confirmed
    ) {
      return
    }


    const nextIssues =
      historicIssues.filter(
        (issue) =>
          issue.id !==
          selectedHistoricIssue.id
      )


    const nextCityIssue =
      nextIssues.find(
        (issue) =>
          belongsToCity(
            issue,
            cityKey
          )
      ) ||
      null


    setHistoricIssues(
      nextIssues
    )


    setSelectedHistoricIssueId(
      nextCityIssue?.id ||
      ''
    )


    setDraft(
      (
        current
      ) => ({
        ...current,

        issueIds:
          nextCityIssue
            ? [
                nextCityIssue.id,
              ]
            : [],
      })
    )


    cancelHistoricIssueEdit()
  }


  // ==========================================================
  // HISTORIC
  // ==========================================================

  function changeHistoricTimeMode(
    nextMode
  ) {
    setDraft(
      (
        current
      ) => {
        const anchorYear =
          current.year ||
          current.startYear ||
          ''


        if (
          nextMode ===
          'event'
        ) {
          return {
            ...current,

            timeMode:
              'event',

            year:
              anchorYear,

            startYear:
              '',

            endYear:
              '',
          }
        }


        if (
          nextMode ===
          'range'
        ) {
          return {
            ...current,

            timeMode:
              'range',

            year:
              anchorYear,

            startYear:
              anchorYear,

            endYear:
              current.endYear ||
              '',
          }
        }


        return {
          ...current,

          timeMode:
            'present',

          year:
            anchorYear,

          startYear:
            anchorYear,

          endYear:
            '',
        }
      }
    )
  }


  function changeHistoricEventYear(
    value
  ) {
    updateDraft(
      'year',
      value
    )
  }


  function changeHistoricStartYear(
    value
  ) {
    setDraft(
      (
        current
      ) => ({
        ...current,

        startYear:
          value,

        year:
          value,
      })
    )
  }


  function changeHistoricPlacementMode(
    mode
  ) {
    setDraft(
      (
        current
      ) => ({
        ...current,

        layerPlacementMode:
          mode,

        layerOverrideType:
          mode ===
          'auto'
            ? ''
            : current.layerOverrideType,

        layerOverrideYear:
          mode ===
          'auto'
            ? ''
            : current.layerOverrideYear,
      })
    )
  }


  function changeHistoricManualLayer(
    value
  ) {
    const [
      layerType,
      year,
    ] =
      String(
        value
      )
        .split(':')


    setDraft(
      (
        current
      ) => ({
        ...current,

        layerOverrideType:
          layerType ||
          '',

        layerOverrideYear:
          year ||
          '',
      })
    )
  }


  // ==========================================================
  // PIN POSITION
  // ==========================================================

  function changePinPositionMode(
    mode
  ) {
    setDraft(
      (
        current
      ) => {
        if (
          mode ===
          'auto'
        ) {
          return {
            ...current,

            pinPositionMode:
              'auto',

            longitude:
              current.searchedLongitude ??
              current.longitude,

            latitude:
              current.searchedLatitude ??
              current.latitude,
          }
        }


        return {
          ...current,

          pinPositionMode:
            'custom',
        }
      }
    )
  }


  function changeCustomPinPosition({
    longitude,
    latitude,
  }) {
    setDraft(
      (
        current
      ) => ({
        ...current,

        longitude,

        latitude,

        pinPositionMode:
          'custom',
      })
    )
  }


  // ==========================================================
  // TTC ROUTE EDITOR
  // ==========================================================

  function enableTtcRoute() {
    setDraft(
      (
        current
      ) => {
        const existingStops =
          normalizeTtcRouteStops(
            current.ttcRouteStops
          )


        const canSeedFromPin =
          existingStops.length ===
            0 &&
          hasRecordCoordinates(
            current
          )


        const seededStops =
          canSeedFromPin
            ? [
                {
                  id:
                    'ttc-route-stop-1',

                  label:
                    String(
                      current.intersection ||
                      current.location ||
                      ''
                    )
                      .trim(),

                  longitude:
                    Number(
                      current.longitude
                    ),

                  latitude:
                    Number(
                      current.latitude
                    ),
                },
              ]
            : existingStops


        return {
          ...current,

          category:
            'ttc',

          source:
            current.source ||
            'TTC',

          ttcRouteEnabled:
            true,

          ttcRouteStops:
            seededStops,

          pinPositionMode:
            'custom',
        }
      }
    )
  }


  function clearTtcRoute() {
    setDraft(
      (
        current
      ) => ({
        ...current,

        ttcRouteEnabled:
          false,

        ttcRouteStops:
          [],

        longitude:
          null,

        latitude:
          null,

        searchedLongitude:
          null,

        searchedLatitude:
          null,

        pinPositionMode:
          'auto',
      })
    )
  }


  function changeTtcRouteStops(
    nextStops
  ) {
    const normalized =
      normalizeTtcRouteStops(
        nextStops
      )


    const firstStop =
      normalized[0] ||
      null


    setDraft(
      (
        current
      ) => ({
        ...current,

        category:
          'ttc',

        source:
          current.source ||
          'TTC',

        ttcRouteEnabled:
          true,

        ttcRouteStops:
          normalized,

        longitude:
          firstStop
            ? firstStop.longitude
            : null,

        latitude:
          firstStop
            ? firstStop.latitude
            : null,

        searchedLongitude:
          firstStop
            ? firstStop.longitude
            : null,

        searchedLatitude:
          firstStop
            ? firstStop.latitude
            : null,

        pinPositionMode:
          'custom',
      })
    )
  }


  function selectSearchedTtcRouteStop(index, result) {
    const longitude = Number(result?.longitude)
    const latitude = Number(result?.latitude)

    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
      return
    }

    const stops = normalizeTtcRouteStops(draft.ttcRouteStops)
    // A search result may replace an existing stop or append the next one.
    // Never skip a stop or change the order of other stops.
    if (index < 0 || index > stops.length) {
      return
    }

    const stop = {
      id: stops[index]?.id || `ttc-route-stop-${Date.now()}-${index + 1}`,
      label: String(result.intersection || result.location || result.name || '').trim(),
      longitude,
      latitude,
    }
    const updated = [...stops]
    if (index === updated.length) {
      updated.push(stop)
    } else {
      updated[index] = stop
    }
    changeTtcRouteStops(updated)
  }


  function updateTtcRouteStopLabel(
    index,
    label
  ) {
    setDraft(
      (
        current
      ) => ({
        ...current,

        ttcRouteStops:
          normalizeTtcRouteStops(
            current.ttcRouteStops
          )
            .map(
              (
                stop,
                stopIndex
              ) =>
                stopIndex ===
                  index
                  ? {
                      ...stop,

                      label,
                    }
                  : stop
            ),
      })
    )
  }


  function removeTtcRouteStop(
    index
  ) {
    const nextStops =
      normalizeTtcRouteStops(
        draft.ttcRouteStops
      )
        .filter(
          (
            _,
            stopIndex
          ) =>
            stopIndex !==
              index
        )


    changeTtcRouteStops(
      nextStops
    )
  }


  function moveTtcRouteStop(
    index,
    direction
  ) {
    const nextStops =
      normalizeTtcRouteStops(
        draft.ttcRouteStops
      )


    const nextIndex =
      index +
      direction


    if (
      index <
        0 ||
      nextIndex <
        0 ||
      nextIndex >=
        nextStops.length
    ) {
      return
    }


    const [
      moved,
    ] =
      nextStops.splice(
        index,
        1
      )


    nextStops.splice(
      nextIndex,
      0,
      moved
    )


    changeTtcRouteStops(
      nextStops
    )
  }


  function undoLastTtcRouteStop() {
    const nextStops =
      normalizeTtcRouteStops(
        draft.ttcRouteStops
      )


    nextStops.pop()


    changeTtcRouteStops(
      nextStops
    )
  }


  // ==========================================================
  // LOCATION
  // ==========================================================

  function changeLocationSearch(
    value
  ) {
    setDraft(
      (
        current
      ) => {
        const keepCustomPin =
          current.pinPositionMode ===
            'custom' &&
          hasRecordCoordinates(
            current
          )


        return {
          ...current,

          location:
            value,

          intersection:
            '',

          longitude:
            keepCustomPin
              ? current.longitude
              : null,

          latitude:
            keepCustomPin
              ? current.latitude
              : null,

          searchedLongitude:
            null,

          searchedLatitude:
            null,

          pinPositionMode:
            keepCustomPin
              ? 'custom'
              : 'auto',

          locationOverridden:
            true,
        }
      }
    )
  }


  function selectLocation(
    result
  ) {
    const longitude =
      Number(
        result.longitude
      )


    const latitude =
      Number(
        result.latitude
      )


    setDraft(
      (
        current
      ) => {
        const keepCustomPin =
          current.pinPositionMode ===
            'custom' &&
          hasRecordCoordinates(
            current
          )


        return {
          ...current,

          location:
            result.location ||
            result.name,

          intersection:
            result.intersection ||
            result.name,

          searchedLongitude:
            longitude,

          searchedLatitude:
            latitude,

          longitude:
            keepCustomPin
              ? current.longitude
              : longitude,

          latitude:
            keepCustomPin
              ? current.latitude
              : latitude,

          pinPositionMode:
            keepCustomPin
              ? 'custom'
              : 'auto',

          locationOverridden:
            true,
        }
      }
    )
  }



  // ==========================================================
  // HISTORIC LIBRARY MANAGER
  // ==========================================================

  function resetHistoricCategoryDraft() {
    setHistoricCategoryEditorOpen(
      false
    )

    setHistoricCategoryEditingId(
      ''
    )

    setHistoricCategoryDraft({
      title:
        '',
      description:
        '',
      pinIcon:
        'map-pin',
      status:
        'published',
      displayOrder:
        0,
    })
  }


  function startNewHistoricCategory() {
    setHistoricCategoryEditingId(
      ''
    )

    setHistoricCategoryDraft({
      title:
        '',
      description:
        '',
      pinIcon:
        'map-pin',
      status:
        'published',
      displayOrder:
        cityHistoricCategories.length,
    })

    setHistoricCategoryEditorOpen(
      true
    )
  }


  function startEditHistoricCategory(
    category
  ) {
    setHistoricCategoryEditorOpen(
      true
    )

    setHistoricCategoryEditingId(
      category?.id ||
      ''
    )

    setHistoricCategoryDraft({
      title:
        category?.title ||
        '',
      description:
        category?.description ||
        '',
      pinIcon:
        getHistoricPinIcon(
          category?.pinIcon ||
          'map-pin'
        ).id,
      status:
        category?.status ===
          'published'
          ? 'published'
          : 'draft',
      displayOrder:
        Number(
          category?.displayOrder ||
          0
        ),
    })
  }


  function saveHistoricCategoryDefinition() {
    const title =
      String(
        historicCategoryDraft.title ||
        ''
      )
        .trim()


    if (
      !title
    ) {
      window.alert(
        'Category name is required.'
      )

      return
    }


    const duplicate =
      historicCategories.some(
        (category) =>
          belongsToCity(
            category,
            cityKey
          ) &&
          category.id !==
            historicCategoryEditingId &&
          String(
            category.title ||
            ''
          )
            .trim()
            .toLowerCase() ===
          title.toLowerCase()
      )


    if (
      duplicate
    ) {
      window.alert(
        'A Historic category with that name already exists.'
      )

      return
    }


    const now =
      new Date()
        .toISOString()


    const existing =
      historicCategories.find(
        (category) =>
          category.id ===
          historicCategoryEditingId
      ) ||
      null


    const nextCategory = {
      ...(existing || {}),

      id:
        existing?.id ||
        createAdminId(
          'historic-category'
        ),

      city:
        cityKey,

      title,

      description:
        String(
          historicCategoryDraft.description ||
          ''
        )
          .trim(),

      pinIcon:
        getHistoricPinIcon(
          historicCategoryDraft.pinIcon ||
          'map-pin'
        ).id,

      status:
        historicCategoryDraft.status ===
          'published'
          ? 'published'
          : 'draft',

      displayOrder:
        Number(
          historicCategoryDraft.displayOrder ||
          0
        ),

      createdAt:
        existing?.createdAt ||
        now,

      updatedAt:
        now,
    }


    const nextCategories =
      existing
        ? historicCategories.map(
            (category) =>
              category.id ===
                existing.id
                ? nextCategory
                : category
          )
        : [
            nextCategory,
            ...historicCategories,
          ]


    setHistoricCategories(
      nextCategories
    )

    saveHistoricCategories(
      nextCategories
    )

    setSelectedHistoricCategoryId(
      nextCategory.id
    )

    setSelectedHistoricLayerId(
      ''
    )

    resetHistoricCategoryDraft()
  }


  function deleteHistoricCategoryDefinition(
    category
  ) {
    if (
      !category?.id
    ) {
      return
    }


    const layerIds =
      historicLayers
        .filter(
          (layer) =>
            layer.categoryId ===
            category.id
        )
        .map(
          (layer) =>
            layer.id
        )


    const layerIdSet =
      new Set(
        layerIds
      )


    const affectedPins =
      allHistoricItems.filter(
        (record) =>
          getHistoricMembershipLayerIds(
            record
          )
            .some(
              (layerId) =>
                layerIdSet.has(
                  layerId
                )
            )
      )


    const pinsDeletedEverywhere =
      affectedPins.filter(
        (record) => {
          const memberships =
            getHistoricMembershipLayerIds(
              record
            )


          return (
            memberships.length >
              0 &&
            memberships.every(
              (layerId) =>
                layerIdSet.has(
                  layerId
                )
            )
          )
        }
      )


    const pinsKeptElsewhere =
      affectedPins.length -
      pinsDeletedEverywhere.length


    const confirmed =
      window.confirm(
        (
          `Delete category "${category.title}" and its ${layerIds.length} layer` +
          (
            layerIds.length ===
              1
              ? ''
              : 's'
          ) +
          '? ' +
          `${pinsDeletedEverywhere.length} pin` +
          (
            pinsDeletedEverywhere.length ===
              1
              ? ''
              : 's'
          ) +
          ' exist only here and will be deleted everywhere. ' +
          `${pinsKeptElsewhere} shared pin` +
          (
            pinsKeptElsewhere ===
              1
              ? ''
              : 's'
          ) +
          ' will keep their other checked memberships.'
        )
      )


    if (
      !confirmed
    ) {
      return
    }


    const nextCategories =
      historicCategories.filter(
        (item) =>
          item.id !==
          category.id
      )


    const nextLayers =
      historicLayers.filter(
        (layer) =>
          layer.categoryId !==
          category.id
      )


    const nextItems =
      allHistoricItems
        .map(
          (record) =>
            removeHistoricMembershipLayers(
              record,
              layerIdSet,
              nextLayers
            )
        )
        .filter(
          Boolean
        )


    setHistoricCategories(
      nextCategories
    )

    setHistoricLayers(
      nextLayers
    )

    setAllHistoricItems(
      nextItems
    )

    saveHistoricCategories(
      nextCategories
    )

    saveHistoricLayers(
      nextLayers
    )

    saveHistoricItems(
      nextItems
    )

    if (
      selectedHistoricCategoryId ===
      category.id
    ) {
      setSelectedHistoricCategoryId(
        ''
      )

      setSelectedHistoricLayerId(
        ''
      )
    }


    if (
      historicCategoryEditingId ===
      category.id
    ) {
      resetHistoricCategoryDraft()
    }


    if (
      editingId &&
      !nextItems.some(
        (record) =>
          record.id ===
          editingId
      )
    ) {
      resetDraft()
    }
  }


  function resetHistoricLayerDraft() {
    setHistoricLayerEditorOpen(
      false
    )

    setHistoricLayerEditingId(
      ''
    )

    setHistoricLayerDraft({
      title:
        '',
      description:
        '',
      pinIcon:
        'map-pin',
      status:
        'published',
      displayOrder:
        0,
    })
  }


  function startNewHistoricLayer() {
    if (
      !selectedHistoricCategoryKey
    ) {
      window.alert(
        'Select a Historic category before creating a layer.'
      )

      return
    }

    setHistoricLayerEditingId(
      ''
    )

    setHistoricLayerDraft({
      title:
        '',
      description:
        '',
      pinIcon:
        getHistoricPinIcon(
          selectedHistoricCategory?.pinIcon ||
          'map-pin'
        ).id,
      status:
        'published',
      displayOrder:
        selectedCategoryHistoricLayers.length,
    })

    setHistoricLayerEditorOpen(
      true
    )
  }


  function startEditHistoricLayer(
    layer
  ) {
    setHistoricLayerEditorOpen(
      true
    )

    setHistoricLayerEditingId(
      layer?.id ||
      ''
    )

    setHistoricLayerDraft({
      title:
        layer?.title ||
        '',
      description:
        layer?.description ||
        '',
      pinIcon:
        getHistoricPinIcon(
          layer?.pinIcon ||
          selectedHistoricCategory?.pinIcon ||
          'map-pin'
        ).id,
      status:
        layer?.status ===
          'published'
          ? 'published'
          : 'draft',
      displayOrder:
        Number(
          layer?.displayOrder ||
          0
        ),
    })
  }


  function saveHistoricLayerDefinition() {
    if (
      !selectedHistoricCategoryKey
    ) {
      window.alert(
        'Select a Historic category before creating a layer.'
      )

      return
    }


    const title =
      String(
        historicLayerDraft.title ||
        ''
      )
        .trim()


    if (
      !title
    ) {
      window.alert(
        'Layer name is required.'
      )

      return
    }


    const duplicate =
      historicLayers.some(
        (layer) =>
          belongsToCity(
            layer,
            cityKey
          ) &&
          layer.categoryId ===
            selectedHistoricCategoryKey &&
          layer.id !==
            historicLayerEditingId &&
          String(
            layer.title ||
            ''
          )
            .trim()
            .toLowerCase() ===
          title.toLowerCase()
      )


    if (
      duplicate
    ) {
      window.alert(
        'A layer with that name already exists in this category.'
      )

      return
    }


    const now =
      new Date()
        .toISOString()


    const existing =
      historicLayers.find(
        (layer) =>
          layer.id ===
          historicLayerEditingId
      ) ||
      null


    const nextLayer = {
      ...(existing || {}),

      id:
        existing?.id ||
        createAdminId(
          'historic-layer'
        ),

      city:
        cityKey,

      categoryId:
        selectedHistoricCategoryKey,

      title,

      description:
        String(
          historicLayerDraft.description ||
          ''
        )
          .trim(),

      pinIcon:
        getHistoricPinIcon(
          historicLayerDraft.pinIcon ||
          selectedHistoricCategory?.pinIcon ||
          'map-pin'
        ).id,

      status:
        historicLayerDraft.status ===
          'published'
          ? 'published'
          : 'draft',

      displayOrder:
        Number(
          historicLayerDraft.displayOrder ||
          0
        ),

      createdAt:
        existing?.createdAt ||
        now,

      updatedAt:
        now,
    }


    const nextLayers =
      existing
        ? historicLayers.map(
            (layer) =>
              layer.id ===
                existing.id
                ? nextLayer
                : layer
          )
        : [
            nextLayer,
            ...historicLayers,
          ]


    setHistoricLayers(
      nextLayers
    )

    saveHistoricLayers(
      nextLayers
    )

    setSelectedHistoricLayerId(
      nextLayer.id
    )

    resetHistoricLayerDraft()
  }


  function deleteHistoricLayerDefinition(
    layer
  ) {
    if (
      !layer?.id
    ) {
      return
    }


    const removedLayerIds =
      new Set([
        layer.id,
      ])


    const affectedPins =
      allHistoricItems.filter(
        (record) =>
          getHistoricMembershipLayerIds(
            record
          )
            .includes(
              layer.id
            )
      )


    const pinsDeletedEverywhere =
      affectedPins.filter(
        (record) =>
          getHistoricMembershipLayerIds(
            record
          )
            .every(
              (layerId) =>
                layerId ===
                  layer.id
            )
      )


    const pinsKeptElsewhere =
      affectedPins.length -
      pinsDeletedEverywhere.length


    const confirmed =
      window.confirm(
        (
          `Delete layer "${layer.title}"? ` +
          `${pinsDeletedEverywhere.length} pin` +
          (
            pinsDeletedEverywhere.length ===
              1
              ? ''
              : 's'
          ) +
          ' exist only in this layer and will be deleted everywhere. ' +
          `${pinsKeptElsewhere} shared pin` +
          (
            pinsKeptElsewhere ===
              1
              ? ''
              : 's'
          ) +
          ' will keep their other checked memberships.'
        )
      )


    if (
      !confirmed
    ) {
      return
    }


    const nextLayers =
      historicLayers.filter(
        (item) =>
          item.id !==
          layer.id
      )


    const nextItems =
      allHistoricItems
        .map(
          (record) =>
            removeHistoricMembershipLayers(
              record,
              removedLayerIds,
              nextLayers
            )
        )
        .filter(
          Boolean
        )


    setHistoricLayers(
      nextLayers
    )

    setAllHistoricItems(
      nextItems
    )

    saveHistoricLayers(
      nextLayers
    )

    saveHistoricItems(
      nextItems
    )

    if (
      selectedHistoricLayerId ===
      layer.id
    ) {
      setSelectedHistoricLayerId(
        ''
      )
    }


    if (
      historicLayerEditingId ===
      layer.id
    ) {
      resetHistoricLayerDraft()
    }


    if (
      editingId &&
      !nextItems.some(
        (record) =>
          record.id ===
          editingId
      )
    ) {
      resetDraft()
    }
  }


  function chooseHistoricCategoryForLibrary(
    categoryId
  ) {
    setSelectedHistoricCategoryId(
      categoryId
    )

    setSelectedHistoricLayerId(
      ''
    )

    resetHistoricLayerDraft()
  }


  function chooseHistoricLayerForLibrary(
    layerId
  ) {
    setSelectedHistoricLayerId(
      layerId
    )
  }


  // ==========================================================
  // HISTORIC BULK IMPORT
  // ==========================================================
  //
  // Expected shape:
  //
  // {
  //   "category": "PEOPLE",
  //   "layer": "FAMOUS HOMES",
  //   "publish": true,
  //   "pins": [...]
  // }
  //
  // Existing pins can be shared into another layer without duplication:
  // {
  //   "category": "MUSIC",
  //   "layer": "HISTORIC SHOWS",
  //   "shareExisting": true,
  //   "pins": [{ "id": "historic-..." }],
  //   "removeDuplicateIds": ["historic-duplicate-..."]
  // }
  //
  // Missing coordinates are resolved through the same Admin location
  // search used by the one-at-a-time editor. Imported Historic records
  // use the same automatic/manual historical-layer fields as normal saves.
  //
  // ==========================================================

  async function importHistoricBulkJson() {
    if (
      historicBulkImportRunning
    ) {
      return
    }


    const raw =
      String(
        historicBulkImportText ||
        ''
      )
        .trim()


    if (
      !raw
    ) {
      setHistoricBulkImportStatus(
        'PASTE HISTORIC JSON FIRST.'
      )

      return
    }


    let payload


    try {
      payload =
        JSON.parse(
          raw
        )
    }
    catch (
      error
    ) {
      console.warn(
        'HISTORIC BULK IMPORT JSON:',
        error
      )

      setHistoricBulkImportStatus(
        'INVALID JSON.'
      )

      return
    }


    if (
      !payload ||
      Array.isArray(
        payload
      ) ||
      typeof payload !==
        'object'
    ) {
      setHistoricBulkImportStatus(
        'USE AN OBJECT WITH CATEGORY, LAYER, AND PINS.'
      )

      return
    }


    const pins =
      Array.isArray(
        payload.pins
      )
        ? payload.pins
        : []


    if (
      pins.length ===
        0
    ) {
      setHistoricBulkImportStatus(
        'NO PINS FOUND.'
      )

      return
    }


    const categorySpec =
      payload.category


    const layerSpec =
      payload.layer


    const categoryTitle =
      String(
        typeof categorySpec ===
          'object'
          ? (
              categorySpec?.title ||
              categorySpec?.name ||
              ''
            )
          : (
              categorySpec ||
              ''
            )
      )
        .trim()


    const layerTitle =
      String(
        typeof layerSpec ===
          'object'
          ? (
              layerSpec?.title ||
              layerSpec?.name ||
              ''
            )
          : (
              layerSpec ||
              ''
            )
      )
        .trim()


    if (
      !categoryTitle ||
      !layerTitle
    ) {
      setHistoricBulkImportStatus(
        'CATEGORY AND LAYER ARE REQUIRED.'
      )

      return
    }


    const requestedDuplicateRemovals =
      Array.isArray(
        payload.removeDuplicateIds
      )
        ? payload.removeDuplicateIds
            .map(
              (id) =>
                String(
                  id ||
                  ''
                )
                  .trim()
            )
            .filter(
              Boolean
            )
        : []


    const confirmed =
      window.confirm(
        (
          `${payload.shareExisting === true ? 'Share' : 'Import'} ` +
          `${pins.length} Historic ` +
          (
            pins.length ===
              1
              ? 'pin'
              : 'pins'
          ) +
          ` into ${categoryTitle.toUpperCase()} → ` +
          `${layerTitle.toUpperCase()}` +
          (
            payload.shareExisting ===
              true &&
            requestedDuplicateRemovals.length >
              0
              ? ` and remove ${requestedDuplicateRemovals.length} duplicate record${requestedDuplicateRemovals.length === 1 ? '' : 's'}`
              : ''
          ) +
          '?'
        )
      )


    if (
      !confirmed
    ) {
      return
    }


    setHistoricBulkImportRunning(
      true
    )

    setHistoricBulkImportStatus(
      'IMPORTING…'
    )


    try {
      const now =
        new Date()
          .toISOString()


      // Always merge from the authoritative server snapshot.
      // localStorage is only a working cache and can lag behind a
      // previously confirmed save.
      const authoritativeSnapshot =
        await refreshHistoricAdminPersistence()


      const normalizeTitle =
        (value) =>
          String(
            value ||
            ''
          )
            .trim()
            .toLowerCase()


      const existingCategories =
        authoritativeSnapshot.categories


      let category =
        existingCategories.find(
          (item) =>
            belongsToCity(
              item,
              cityKey
            ) &&
            normalizeTitle(
              item.title
            ) ===
              normalizeTitle(
                categoryTitle
              )
        ) ||
        null


      const categoryInput =
        typeof categorySpec ===
          'object'
          ? categorySpec
          : {}


      if (
        !category
      ) {
        category = {
          id:
            createAdminId(
              'historic-category'
            ),

          city:
            cityKey,

          title:
            categoryTitle,

          description:
            String(
              categoryInput.description ||
              ''
            )
              .trim(),

          pinIcon:
            getHistoricPinIcon(
              categoryInput.pinIcon ||
              'map-pin'
            ).id,

          displayOrder:
            Number(
              categoryInput.displayOrder ||
              0
            ),

          status:
            payload.publishCollection ===
              false
              ? 'draft'
              : 'published',

          createdAt:
            now,

          updatedAt:
            now,
        }
      }
      else if (
        payload.publishCollection !==
          false &&
        category.status !==
          'published'
      ) {
        category = {
          ...category,

          status:
            payload.publishCollection ===
              false
              ? 'draft'
              : 'published',

          updatedAt:
            now,
        }
      }


      const nextCategories = [
        category,
        ...existingCategories.filter(
          (item) =>
            item.id !==
            category.id
        ),
      ]


      const existingLayers =
        authoritativeSnapshot.layers


      let layer =
        existingLayers.find(
          (item) =>
            belongsToCity(
              item,
              cityKey
            ) &&
            item.categoryId ===
              category.id &&
            normalizeTitle(
              item.title
            ) ===
              normalizeTitle(
                layerTitle
              )
        ) ||
        null


      const layerInput =
        typeof layerSpec ===
          'object'
          ? layerSpec
          : {}


      if (
        !layer
      ) {
        layer = {
          id:
            createAdminId(
              'historic-layer'
            ),

          city:
            cityKey,

          categoryId:
            category.id,

          title:
            layerTitle,

          description:
            String(
              layerInput.description ||
              ''
            )
              .trim(),

          pinIcon:
            getHistoricPinIcon(
              layerInput.pinIcon ||
              category.pinIcon ||
              'map-pin'
            ).id,

          displayOrder:
            Number(
              layerInput.displayOrder ||
              0
            ),

          status:
            'published',

          createdAt:
            now,

          updatedAt:
            now,
        }
      }
      else if (
        payload.publishCollection !==
          false &&
        layer.status !==
          'published'
      ) {
        layer = {
          ...layer,

          status:
            'published',

          updatedAt:
            now,
        }
      }


      const nextLayers = [
        layer,
        ...existingLayers.filter(
          (item) =>
            item.id !==
            layer.id
        ),
      ]


      const currentHistoric =
        authoritativeSnapshot.items
          .map(
            normalizeHistoricRecord
          )


      if (
        payload.shareExisting ===
          true
      ) {
        const sharedIds =
          []


        const skipped =
          []


        const unresolved =
          []


        let nextHistoric =
          currentHistoric


        for (
          let index =
            0;
          index <
            pins.length;
          index +=
            1
        ) {
          const input =
            pins[
              index
            ]


          if (
            !input ||
            typeof input !==
              'object' ||
            Array.isArray(
              input
            )
          ) {
            unresolved.push(
              `#${index + 1}`
            )

            continue
          }


          const requestedId =
            String(
              input.id ||
              ''
            )
              .trim()


          const requestedTitle =
            String(
              input.title ||
              ''
            )
              .trim()


          let matches =
            []


          if (
            requestedId
          ) {
            matches =
              nextHistoric.filter(
                (record) =>
                  belongsToCity(
                    record,
                    cityKey
                  ) &&
                  record.id ===
                    requestedId
              )
          }
          else if (
            requestedTitle
          ) {
            matches =
              nextHistoric.filter(
                (record) =>
                  belongsToCity(
                    record,
                    cityKey
                  ) &&
                  normalizeTitle(
                    record.title
                  ) ===
                    normalizeTitle(
                      requestedTitle
                    )
              )
          }


          const label =
            requestedTitle ||
            requestedId ||
            `#${index + 1}`


          if (
            matches.length !==
              1
          ) {
            unresolved.push(
              matches.length >
                1
                ? `${label} · ambiguous`
                : `${label} · not found`
            )

            continue
          }


          const record =
            matches[0]


          if (
            record.historicLayerId ===
              layer.id ||
            normalizeHistoricAdditionalLayerIds(
              record.additionalHistoricLayerIds,
              record.historicLayerId
            )
              .includes(
                layer.id
              )
          ) {
            skipped.push(
              record.title ||
              label
            )

            continue
          }


          const nextRecord =
            normalizeHistoricRecord({
              ...record,

              additionalHistoricLayerIds:
                [
                  ...normalizeHistoricAdditionalLayerIds(
                    record.additionalHistoricLayerIds,
                    record.historicLayerId
                  ),
                  layer.id,
                ],

              updatedAt:
                now,
            })


          nextHistoric =
            nextHistoric.map(
              (item) =>
                item.id ===
                  nextRecord.id
                  ? nextRecord
                  : item
            )


          sharedIds.push(
            nextRecord.id
          )
        }


        const sharedIdSet =
          new Set(
            sharedIds
          )


        const duplicateIdsToRemove =
          new Set(
            requestedDuplicateRemovals
          )


        const removedDuplicateIds =
          []


        if (
          duplicateIdsToRemove.size >
            0
        ) {
          nextHistoric =
            nextHistoric.filter(
              (record) => {
                if (
                  !belongsToCity(
                    record,
                    cityKey
                  ) ||
                  !duplicateIdsToRemove.has(
                    record.id
                  ) ||
                  sharedIdSet.has(
                    record.id
                  )
                ) {
                  return true
                }


                removedDuplicateIds.push(
                  record.id
                )

                return false
              }
            )
        }


        if (
          sharedIds.length ===
            0 &&
          removedDuplicateIds.length ===
            0
        ) {
          setHistoricBulkImportStatus(
            (
              'NOTHING SHARED' +
              (
                unresolved.length >
                  0
                  ? (
                      ' · ' +
                      unresolved
                        .slice(
                          0,
                          5
                        )
                        .join(
                          ' | '
                        )
                    )
                  : ''
              )
            )
          )

          return
        }


        const categorySave =
          await saveHistoricCategories(
            nextCategories
          )


        if (
          !categorySave
        ) {
          throw new Error(
            'Historic categories were not saved to the server.'
          )
        }


        const layerSave =
          await saveHistoricLayers(
            nextLayers
          )


        if (
          !layerSave
        ) {
          throw new Error(
            'Historic layers were not saved to the server.'
          )
        }


        const persistedSnapshot =
          await saveHistoricItems(
            nextHistoric
          )


        if (
          !persistedSnapshot ||
          persistedSnapshot.items.length !==
            nextHistoric.length
        ) {
          throw new Error(
            'Shared Historic layer assignments were not saved to the server.'
          )
        }


        setHistoricCategories(
          persistedSnapshot.categories
        )

        setHistoricLayers(
          persistedSnapshot.layers
        )

        setSelectedHistoricCategoryId(
          category.id
        )

        setSelectedHistoricLayerId(
          layer.id
        )

        setHistoricLibrarySearch(
          ''
        )

        setAllHistoricItems(
          persistedSnapshot.items
            .map(
              normalizeHistoricRecord
            )
        )


        writeHistoricLastBatchIds(
          cityKey,
          sharedIds
        )

        setHistoricLastBatchIds(
          sharedIds
        )

        setHistoricRecordFilter(
          'last-batch'
        )

        setRecordsPanel(
          'published'
        )

        setHistoricBulkImportText(
          ''
        )

        setHistoricBulkImportStatus(
          [
            `SHARED ${sharedIds.length}`,
            skipped.length >
              0
              ? `ALREADY SHARED ${skipped.length}`
              : '',
            unresolved.length >
              0
              ? `UNRESOLVED ${unresolved.length}`
              : '',
            removedDuplicateIds.length >
              0
              ? `REMOVED ${removedDuplicateIds.length} DUPLICATE${removedDuplicateIds.length === 1 ? '' : 'S'}`
              : '',
            `${category.title.toUpperCase()} → ${layer.title.toUpperCase()}`,
          ]
            .filter(
              Boolean
            )
            .join(
              ' · '
            ) +
          (
            unresolved.length >
              0
              ? (
                  ' · CHECK: ' +
                  unresolved
                    .slice(
                      0,
                      5
                    )
                    .join(
                      ' | '
                    )
                )
              : ''
          )
        )

        return
      }


      const existingTitles =
        new Set(
          currentHistoric
            .filter(
              (record) =>
                belongsToCity(
                  record,
                  cityKey
                ) &&
                historicRecordHasLayer(
                  record,
                  layer.id
                )
            )
            .map(
              (record) =>
                normalizeTitle(
                  record.title
                )
            )
            .filter(
              Boolean
            )
        )


      const imported =
        []


      const skipped =
        []


      const unresolved =
        []


      for (
        let index =
          0;
        index <
          pins.length;
        index +=
          1
      ) {
        const input =
          pins[
            index
          ]


        if (
          !input ||
          typeof input !==
            'object' ||
          Array.isArray(
            input
          )
        ) {
          unresolved.push(
            `#${index + 1}`
          )

          continue
        }


        const title =
          String(
            input.title ||
            ''
          )
            .trim()


        if (
          !title
        ) {
          unresolved.push(
            `#${index + 1} missing title`
          )

          continue
        }


        if (
          existingTitles.has(
            normalizeTitle(
              title
            )
          )
        ) {
          skipped.push(
            title
          )

          continue
        }


        let longitude =
          isUsableCoordinate(
            input.longitude
          )
            ? Number(
                input.longitude
              )
            : null


        let latitude =
          isUsableCoordinate(
            input.latitude
          )
            ? Number(
                input.latitude
              )
            : null


        let searchedLongitude =
          isUsableCoordinate(
            input.searchedLongitude
          )
            ? Number(
                input.searchedLongitude
              )
            : longitude


        let searchedLatitude =
          isUsableCoordinate(
            input.searchedLatitude
          )
            ? Number(
                input.searchedLatitude
              )
            : latitude


        let location =
          String(
            input.location ||
            input.address ||
            ''
          )
            .trim()


        let intersection =
          String(
            input.intersection ||
            ''
          )
            .trim()


        if (
          !isUsableCoordinate(
            longitude
          ) ||
          !isUsableCoordinate(
            latitude
          )
        ) {
          const searchValue =
            intersection ||
            location


          if (
            searchValue
          ) {
            try {
              const locationResults =
                await searchLocation({
                  value:
                    searchValue,

                  city,
                })


              const firstResult =
                locationResults?.[
                  0
                ] ||
                null


              if (
                firstResult &&
                isUsableCoordinate(
                  firstResult.longitude
                ) &&
                isUsableCoordinate(
                  firstResult.latitude
                )
              ) {
                longitude =
                  Number(
                    firstResult.longitude
                  )


                latitude =
                  Number(
                    firstResult.latitude
                  )


                searchedLongitude =
                  longitude


                searchedLatitude =
                  latitude


                location =
                  location ||
                  firstResult.location ||
                  firstResult.name ||
                  searchValue


                intersection =
                  intersection ||
                  firstResult.intersection ||
                  ''
              }
            }
            catch (
              error
            ) {
              console.warn(
                'HISTORIC BULK LOCATION SEARCH FAILED:',
                title,
                error
              )
            }
          }
        }


        if (
          !isUsableCoordinate(
            longitude
          ) ||
          !isUsableCoordinate(
            latitude
          )
        ) {
          unresolved.push(
            `${title} · location`
          )

          continue
        }


        const requestedTimeMode =
          String(
            input.timeMode ||
            'event'
          )
            .trim()
            .toLowerCase()


        const timeMode =
          [
            'event',
            'range',
            'present',
          ].includes(
            requestedTimeMode
          )
            ? requestedTimeMode
            : 'event'


        const requestedStoryLayer =
          input.storyLayer &&
          typeof input.storyLayer ===
            'object'
            ? input.storyLayer
            : null


        const requestedLayerType =
          String(
            requestedStoryLayer?.layerType ||
            requestedStoryLayer?.type ||
            input.layerOverrideType ||
            ''
          )
            .trim()
            .toLowerCase()


        const requestedLayerYear =
          Number(
            requestedStoryLayer?.year ||
            input.layerOverrideYear ||
            0
          )


        const hasManualLayer =
          (
            requestedLayerType ===
              'map' ||
            requestedLayerType ===
              'aerial'
          ) &&
          Number.isFinite(
            requestedLayerYear
          ) &&
          requestedLayerYear >
            0


        if (
          hasManualLayer
        ) {
          const manualLayerExists =
            historicalLayers.some(
              (historicLayer) =>
                historicLayer.layerType ===
                  requestedLayerType &&
                historicLayer.year ===
                  requestedLayerYear
            )


          if (
            !manualLayerExists
          ) {
            unresolved.push(
              (
                `${title} · ` +
                `${requestedLayerYear} ` +
                `${requestedLayerType} unavailable`
              )
            )

            continue
          }
        }


        const eventDate =
          String(
            input.eventDate ||
            ''
          )
            .trim()


        const eventDateYear =
          eventDate.match(
            /^(\d{4})-/
          )?.[
            1
          ] ||
          ''


        const anchorYear =
          String(
            input.year ||
            input.startYear ||
            eventDateYear ||
            (
              hasManualLayer
                ? requestedLayerYear
                : ''
            )
          )
            .trim()


        if (
          !hasManualLayer &&
          (
            !Number.isFinite(
              Number(
                anchorYear
              )
            ) ||
            Number(
              anchorYear
            ) <=
              0
          )
        ) {
          unresolved.push(
            `${title} · historic year`
          )

          continue
        }


        let record = {
          ...EMPTY_HISTORIC,

          ...input,

          id:
            input.id ||
            createAdminId(
              'historic'
            ),

          city:
            cityKey,

          type:
            'historic',

          title,

          description:
            String(
              input.description ||
              ''
            )
              .trim(),

          location,

          intersection,

          longitude,

          latitude,

          searchedLongitude,

          searchedLatitude,

          pinPositionMode:
            input.pinPositionMode ||
            'auto',

          category:
            input.category ||
            'place',

          historicCategoryId:
            category.id,

          historicLayerId:
            layer.id,

          additionalHistoricLayerIds:
            normalizeHistoricAdditionalLayerIds(
              input.additionalHistoricLayerIds,
              layer.id
            )
              .filter(
                (layerId) =>
                  nextLayers.some(
                    (historicLayer) =>
                      historicLayer.id ===
                        layerId
                  )
              ),

          issueIds:
            Array.isArray(
              input.issueIds
            )
              ? input.issueIds
              : [],

          issueSection:
            String(
              input.issueSection ||
              ''
            )
              .trim(),

          editorialStatus:
            input.editorialStatus ||
            (
              payload.publish ===
                true
                ? 'ready'
                : 'researching'
            ),

          pinIcon:
            getHistoricPinIcon(
              input.pinIcon ||
              category.pinIcon ||
              'map-pin'
            ).id,

          year:
            anchorYear,

          timeMode,

          startYear:
            timeMode ===
              'range' ||
            timeMode ===
              'present'
              ? String(
                  input.startYear ||
                  anchorYear
                )
                  .trim()
              : '',

          endYear:
            timeMode ===
              'range'
              ? String(
                  input.endYear ||
                  ''
                )
                  .trim()
              : '',

          layerPlacementMode:
            hasManualLayer
              ? 'manual'
              : 'auto',

          layerOverrideType:
            hasManualLayer
              ? requestedLayerType
              : '',

          layerOverrideYear:
            hasManualLayer
              ? requestedLayerYear
              : '',

          source:
            String(
              input.source ||
              ''
            )
              .trim(),

          sourceUrl:
            normalizeSourceUrl(
              input.sourceUrl
            ),

          imageUrl:
            normalizeSourceUrl(
              input.imageUrl
            ),

          sources:
            Array.isArray(
              input.sources
            )
              ? input.sources
              : undefined,

          active:
            typeof input.active ===
              'boolean'
              ? input.active
              : payload.publish ===
                  true,

          createdAt:
            input.createdAt ||
            now,

          updatedAt:
            now,
        }


        const automaticLayers =
          getAutomaticHistoricLayers({
            city,
            record,
          })


        if (
          !hasManualLayer &&
          automaticLayers.length ===
            0
        ) {
          unresolved.push(
            `${title} · no historic view`
          )

          continue
        }


        record = {
          ...record,

          autoLayers:
            automaticLayers.map(
              (historicLayer) => ({
                year:
                  historicLayer.year,

                layerType:
                  historicLayer.layerType,
              })
            ),
        }


        imported.push(
          normalizeHistoricRecord(
            record
          )
        )


        existingTitles.add(
          normalizeTitle(
            title
          )
        )
      }


      if (
        imported.length ===
          0
      ) {
        const detail =
          unresolved.length >
            0
            ? (
                ' · ' +
                unresolved
                  .slice(
                    0,
                    5
                  )
                  .join(
                    ' | '
                  )
              )
            : ''


        setHistoricBulkImportStatus(
          (
            'NOTHING IMPORTED' +
            detail
          )
        )

        return
      }


      const categorySave =
        await saveHistoricCategories(
          nextCategories
        )


      if (
        !categorySave
      ) {
        throw new Error(
          'Historic categories were not saved to the server.'
        )
      }


      const layerSave =
        await saveHistoricLayers(
          nextLayers
        )


      if (
        !layerSave
      ) {
        throw new Error(
          'Historic layers were not saved to the server.'
        )
      }


      const nextHistoric = [
        ...imported,
        ...currentHistoric,
      ]


      const persistedSnapshot =
        await saveHistoricItems(
          nextHistoric
        )


      if (
        !persistedSnapshot ||
        persistedSnapshot.items.length !==
          nextHistoric.length
      ) {
        throw new Error(
          'Historic pins were not saved to the server.'
        )
      }


      setHistoricCategories(
        persistedSnapshot.categories
      )


      setHistoricLayers(
        persistedSnapshot.layers
      )


      setSelectedHistoricCategoryId(
        category.id
      )


      setSelectedHistoricLayerId(
        layer.id
      )


      setHistoricLibrarySearch(
        ''
      )


      setAllHistoricItems(
        persistedSnapshot.items
          .map(
            normalizeHistoricRecord
          )
      )


      const importedIds =
        imported
          .map(
            (record) =>
              record.id
          )
          .filter(
            Boolean
          )


      writeHistoricLastBatchIds(
        cityKey,
        importedIds
      )


      setHistoricLastBatchIds(
        importedIds
      )


      setHistoricRecordFilter(
        'last-batch'
      )


      setRecordsPanel(
        'published'
      )


      const statusParts = [
        `IMPORTED ${imported.length}`,
      ]


      if (
        skipped.length >
          0
      ) {
        statusParts.push(
          `SKIPPED ${skipped.length} DUPLICATE`
        )
      }


      if (
        unresolved.length >
          0
      ) {
        statusParts.push(
          `UNRESOLVED ${unresolved.length}`
        )
      }


      statusParts.push(
        (
          `${category.title.toUpperCase()} → ` +
          `${layer.title.toUpperCase()}`
        )
      )


      statusParts.push(
        payload.publish ===
          true
          ? 'PUBLISHED'
          : 'DRAFTS'
      )


      setHistoricBulkImportText(
        ''
      )


      setHistoricBulkImportStatus(
        statusParts.join(
          ' · '
        ) +
        (
          unresolved.length >
            0
            ? (
                ' · CHECK: ' +
                unresolved
                  .slice(
                    0,
                    5
                  )
                  .join(
                    ' | '
                  )
              )
            : ''
        )
      )
    }
    catch (
      error
    ) {
      console.error(
        'HISTORIC BULK IMPORT FAILED:',
        error
      )


      setHistoricBulkImportStatus(
        (
          'IMPORT FAILED · ' +
          (
            error?.message ||
            'UNKNOWN ERROR'
          )
        )
      )
    }
    finally {
      setHistoricBulkImportRunning(
        false
      )
    }
  }


  // ==========================================================

  // ==========================================================
  // TOP EATS · REVIEWED ANNUAL JSON IMPORT
  // ==========================================================
  const topEatsKey = (name, address) =>
    `${String(name || '').trim().toLowerCase().replace(/\s+/g, ' ')}|${String(address || '').trim().toLowerCase().replace(/\s+/g, ' ')}`

  const topEatsCurrent = records.filter((record) => record.topEats === true)
  const topEatsPrepared = topEatsImport
    ? topEatsImport.restaurants.map((item) => {
        const previous = topEatsCurrent.find((record) =>
          topEatsKey(record.title, record.location || record.address) === topEatsKey(item.name, item.address)
        ) || null
        const candidate = {
          ...(previous || {}),
          city: 'toronto', type: 'new', newType: 'business',
          category: 'restaurant', topEats: true,
          title: item.name, location: item.address,
          michelinDistinction: item.michelinDistinction,
          ...(item.cuisine !== undefined ? { cuisine: item.cuisine } : {}),
          ...(item.website !== undefined ? { businessUrl: item.website } : {}),
          ...(item.latitude !== undefined ? { latitude: item.latitude, searchedLatitude: item.latitude } : {}),
          ...(item.longitude !== undefined ? { longitude: item.longitude, searchedLongitude: item.longitude } : {}),
          ...(previous ? {} : {
            id: `top-eats-${topEatsKey(item.name, item.address).split('').reduce((hash, char) => (Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0), 2166136261).toString(36)}`,
            publishedAt: new Date().toISOString(), active: true, status: 'open',
            lifecycleOverride: 'keep-live',
          }),
          topEatsSelectionYear: topEatsImport.year,
        }
        const changed = !previous || ['michelinDistinction', 'cuisine', 'businessUrl', 'latitude', 'longitude', 'location']
          .some((key) => String(previous[key] ?? '') !== String(candidate[key] ?? ''))
        return { previous, candidate, kind: !previous ? 'NEW' : changed ? 'UPDATED' : 'UNCHANGED' }
      })
    : []

  const topEatsMissing = topEatsImport?.completeSnapshot
    ? topEatsCurrent.filter((record) => !topEatsImport.restaurants.some((item) =>
        topEatsKey(record.title, record.location || record.address) === topEatsKey(item.name, item.address)
      ))
    : []

  async function loadTopEatsJson(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setTopEatsImport(null)
    setTopEatsImportMessage('')
    try {
      if (file.size > 1000000) throw new Error('File is too large (1 MB maximum).')
      const payload = JSON.parse(await file.text())
      if (payload?.category !== 'TOP EATS' || !Number.isInteger(payload.year) ||
          payload.year < 2020 || payload.year > 2100 ||
          typeof payload.completeSnapshot !== 'boolean' ||
          !Array.isArray(payload.restaurants) || !payload.restaurants.length || payload.restaurants.length > 300) {
        throw new Error('Expected category TOP EATS, year, completeSnapshot boolean, and 1–300 restaurants.')
      }
      const seen = new Set()
      const restaurants = payload.restaurants.map((item, index) => {
        const name = String(item.name || '').trim()
        const address = String(item.address || '').trim()
        const rawDistinction = String(item.michelinDistinction || '').trim().toLowerCase()
        const distinctions = { selected: 'selected', bib: 'bib', '1': '1', '2': '2', '3': '3',
          '1 star': '1', '2 stars': '2', '3 stars': '3', 'bib gourmand': 'bib', 'michelin selected': 'selected' }
        if (!name || !address || !Object.hasOwn(distinctions, rawDistinction)) {
          throw new Error(`Restaurant ${index + 1}: name, address or Michelin distinction invalid.`)
        }
        const key = topEatsKey(name, address)
        if (seen.has(key)) throw new Error(`Duplicate restaurant: ${name} / ${address}`)
        seen.add(key)
        const existing = records.find((record) => record.topEats === true &&
          topEatsKey(record.title, record.location || record.address) === key)
        const latitude = item.latitude === undefined ? undefined : Number(item.latitude)
        const longitude = item.longitude === undefined ? undefined : Number(item.longitude)
        if ((latitude !== undefined && (!Number.isFinite(latitude) || latitude < 43.4 || latitude > 44)) ||
            (longitude !== undefined && (!Number.isFinite(longitude) || longitude < -80.1 || longitude > -79))) {
          throw new Error(`${name}: invalid Toronto coordinates.`)
        }
        if (!existing && (latitude === undefined || longitude === undefined)) {
          throw new Error(`${name}: new restaurants require verified latitude and longitude.`)
        }
        return { name, address, michelinDistinction: distinctions[rawDistinction],
          ...(item.cuisine !== undefined ? { cuisine: String(item.cuisine) } : {}),
          ...(item.website !== undefined ? { website: String(item.website) } : {}),
          ...(latitude !== undefined ? { latitude } : {}),
          ...(longitude !== undefined ? { longitude } : {}) }
      })
      setTopEatsImport({ year: payload.year, completeSnapshot: payload.completeSnapshot, restaurants })
      setTopEatsImportMessage('JSON validated. Review the changes below before publishing.')
    } catch (error) {
      setTopEatsImportMessage(`IMPORT BLOCKED: ${error.message}`)
    }
  }

  function stageTopEatsImport() {
    if (!topEatsImport) return
    const incoming = topEatsPrepared.filter((item) => item.kind !== 'UNCHANGED')
    if (!incoming.length) { setTopEatsImportMessage('Nothing new to review.'); return }
    if (!window.confirm(`Add ${incoming.length} TOP EATS records to the Admin review queue? Nothing will publish.`)) return
    // Preserve existing drafts on reimport; updated JSON replaces only matching pending drafts.
    const importedKeys = new Set(incoming.map((item) => topEatsKey(item.candidate.title, item.candidate.location)))
    const retained = reviewItems.filter((item) => !(item.topEats === true && importedKeys.has(topEatsKey(item.title, item.location || item.address))))
    const stamped = new Date().toISOString()
    const staged = incoming.map(({ candidate }) => ({
      ...candidate,
      id: `review-${candidate.id}`,
      topEatsPublishedId: candidate.id,
      createdAt: stamped,
      origin: 'manual',
      active: true,
    }))
    persistReview([...staged, ...retained])
    setNewTypeFilter('top-eats')
    setTopEatsImport(null)
    setTopEatsImportMessage(`STAGED ${staged.length} TOP EATS drafts. Select a restaurant in REVIEW, edit its details, then publish it individually.`)
  }

  // ==========================================================
  // PERSIST PUBLISHED
  // ==========================================================

  function persistRecords(
    nextCityRecords
  ) {
    if (
      tab ===
      'news'
    ) {
      const latestAll =
        getNewsItems()
          .map(
            normalizePinRecord
          )


      const nextAll =
        replaceCityRecords({
          allRecords:
            latestAll,

          cityKey,

          nextCityRecords,
        })


      setAllNewsItems(
        nextAll
      )


      saveNewsItems(
        nextAll
      )


      return
    }


    if (
      tab ===
      'new'
    ) {
      const latestAll =
        getNewItems()
          .map(
            normalizePinRecord
          )


      const nextAll =
        replaceCityRecords({
          allRecords:
            latestAll,

          cityKey,

          nextCityRecords,
        })


      setAllNewItems(
        nextAll
      )


      saveNewItems(
        nextAll
      )


      return
    }


    const latestAll =
      getHistoricItems()
        .map(
          normalizeHistoricRecord
        )


    const nextAll =
      replaceCityRecords({
        allRecords:
          latestAll,

        cityKey,

        nextCityRecords,
      })


    setAllHistoricItems(
      nextAll
    )


    saveHistoricItems(
      nextAll
    )
  }


  // ==========================================================
  // PERSIST REVIEW
  // ==========================================================

  function persistReview(
    nextCityReview
  ) {
    if (
      tab ===
      'news'
    ) {
      const latestAll =
        getNewsReviewItems()
          .map(
            normalizePinRecord
          )


      const nextAll =
        replaceCityRecords({
          allRecords:
            latestAll,

          cityKey,

          nextCityRecords:
            nextCityReview,
        })


      setAllNewsReviewItems(
        nextAll
      )


      saveNewsReviewItems(
        nextAll
      )


      return
    }


    if (
      tab ===
      'new'
    ) {
      const latestAll =
        getNewReviewItems()
          .map(
            normalizePinRecord
          )


      const nextAll =
        replaceCityRecords({
          allRecords:
            latestAll,

          cityKey,

          nextCityRecords:
            nextCityReview,
        })


      setAllNewReviewItems(
        nextAll
      )


      saveNewReviewItems(
        nextAll
      )
    }
  }


  // ==========================================================
  // BUILD RECORD
  // ==========================================================

  function buildRecord() {
    const title =
      String(
        draft.title ||
        ''
      )
        .trim()


    if (
      !title
    ) {
      window.alert(
        'Add a title first.'
      )


      return null
    }


    let record = {
      ...draft,

      title,

      city:
        cityKey,

      sourceUrl:
        normalizeSourceUrl(
          draft.sourceUrl
        ),

      businessUrl:
        normalizeSourceUrl(
          draft.businessUrl
        ),

      imageUrl:
        normalizeSourceUrl(
          draft.imageUrl
        ),

      videoUrl:
        normalizeSourceUrl(
          draft.videoUrl
        ),

      longitude:
        isUsableCoordinate(
          draft.longitude
        )
          ? Number(
              draft.longitude
            )
          : null,

      latitude:
        isUsableCoordinate(
          draft.latitude
        )
          ? Number(
              draft.latitude
            )
          : null,

      searchedLongitude:
        isUsableCoordinate(
          draft.searchedLongitude
        )
          ? Number(
              draft.searchedLongitude
            )
          : null,

      searchedLatitude:
        isUsableCoordinate(
          draft.searchedLatitude
        )
          ? Number(
              draft.searchedLatitude
            )
          : null,

      pinPositionMode:
        draft.pinPositionMode ||
        'auto',

      active:
        tab ===
          'historic'
          ? draft.active !==
              false
          : true,

      updatedAt:
        new Date()
          .toISOString(),
    }


    if (
      tab ===
        'news'
    ) {
      const routeStops =
        normalizeTtcRouteStops(
          record.ttcRouteStops
        )


      const routeEnabled =
        record.ttcRouteEnabled ===
          true ||
        routeStops.length >
          0


      if (
        routeEnabled
      ) {
        const firstStop =
          routeStops[0] ||
          null


        const lastStop =
          routeStops[
            routeStops.length -
            1
          ] ||
          null


        record.ttcRouteEnabled =
          true


        record.ttcRouteStops =
          routeStops


        record.category =
          'ttc'


        record.source =
          record.source ||
          'TTC'


        record.pinPositionMode =
          'custom'


        if (
          firstStop
        ) {
          record.longitude =
            firstStop.longitude


          record.latitude =
            firstStop.latitude


          record.searchedLongitude =
            firstStop.longitude


          record.searchedLatitude =
            firstStop.latitude
        }


        if (
          !String(
            record.location ||
            ''
          )
            .trim() &&
          firstStop &&
          lastStop
        ) {
          const firstLabel =
            firstStop.label ||
            'START'


          const lastLabel =
            lastStop.label ||
            'END'


          record.location =
            `${firstLabel} → ${lastLabel}`
        }
      }
      else {
        record.ttcRouteEnabled =
          false


        record.ttcRouteStops =
          []
      }
    }


    if (
      tab ===
        'new'
    ) {
      const subtype =
        getNewServerSubtype(
          record
        )


      if (
        subtype
      ) {
        record.newType =
          subtype
      }
    }


    if (
      tab ===
        'new' &&
      (
        record.category ===
          'store' ||
        record.category ===
          'restaurant' ||
        record.category ===
          'business'
      ) &&
      String(
        record.status ||
        ''
      )
        .toLowerCase() ===
        'open' &&
      record.expectedAt
    ) {
      record.openedAt =
        record.expectedAt
    }


    if (
      tab ===
      'historic'
    ) {
      const validHistoricLayerIds =
        new Set(
          cityHistoricLayers
            .map(
              (layer) =>
                layer.id
            )
            .filter(
              Boolean
            )
        )


      const validMembershipLayerIds =
        getHistoricMembershipLayerIds(
          record
        )
          .filter(
            (layerId) =>
              validHistoricLayerIds.has(
                layerId
              )
          )


      if (
        validMembershipLayerIds.length ===
          0
      ) {
        window.alert(
          'Choose at least one APPEARS IN layer before saving this Historic pin.'
        )


        return null
      }


      const nextPrimaryLayerId =
        validMembershipLayerIds.includes(
          record.historicLayerId
        )
          ? record.historicLayerId
          : validMembershipLayerIds[0]


      const nextPrimaryLayer =
        cityHistoricLayers.find(
          (layer) =>
            layer.id ===
              nextPrimaryLayerId
        ) ||
        null


      record.historicLayerId =
        nextPrimaryLayerId


      record.historicCategoryId =
        nextPrimaryLayer?.categoryId ||
        ''


      record.additionalHistoricLayerIds =
        validMembershipLayerIds.filter(
          (layerId) =>
            layerId !==
              nextPrimaryLayerId
        )


      const automaticLayers =
        getAutomaticHistoricLayers({
          city,
          record,
        })


      record = {
        ...record,

        editorialStatus:
          record.editorialStatus ||
          'researching',

        autoLayers:
          automaticLayers.map(
            (layer) => ({
              year:
                layer.year,

              layerType:
                layer.layerType,
            })
          ),
      }


      if (
        record.timeMode ===
        'event'
      ) {
        record.startYear =
          ''

        record.endYear =
          ''
      }


      if (
        record.timeMode ===
        'range'
      ) {
        record.year =
          record.startYear
      }


      if (
        record.timeMode ===
        'present'
      ) {
        record.year =
          record.startYear

        record.endYear =
          ''
      }
    }


    return record
  }


  // ==========================================================
  // SAVE
  // ==========================================================

  async function saveDraft(
    event
  ) {
    event.preventDefault()


    const record =
      buildRecord()


    if (
      !record
    ) {
      return
    }


    if (
      tab ===
        'news' &&
      record.ttcRouteEnabled ===
        true
    ) {
      const routeStops =
        normalizeTtcRouteStops(
          record.ttcRouteStops
        )


      if (
        routeStops.length <
          2
      ) {
        window.alert(
          'Add at least two TTC route stops before publishing.'
        )


        return
      }
    }


    if (
      tab ===
        'new' &&
      getNewServerSubtype(
        record
      ) ===
        'events'
    ) {
      if (
        !String(
          record.location ||
          record.intersection ||
          ''
        )
          .trim()
      ) {
        window.alert(
          'Choose a map location before saving this Community place.'
        )


        return
      }


      if (
        !hasRecordCoordinates(
          record
        )
      ) {
        window.alert(
          'Confirm the map pin before saving this Community place.'
        )


        return
      }
    }


    if (
      editingReviewId
    ) {
      const sourceReview =
        reviewItems.find(
          (item) =>
            item.id ===
            editingReviewId
        )


      if (
        tab ===
          'new' &&
        sourceReview &&
        isNowServingLead(
          sourceReview
        )
      ) {
        if (
          !String(
            record.location ||
            record.intersection ||
            ''
          )
            .trim()
        ) {
          window.alert(
            'Confirm the restaurant location before publishing.'
          )


          return
        }


        if (
          !hasRecordCoordinates(
            record
          )
        ) {
          window.alert(
            'Confirm the map pin before publishing this restaurant.'
          )


          return
        }
      }


      // TPS UPDATE must publish the newly approved case release. The
      // acknowledge-only path below is for other feeds and TPS RESOLVE.
      if (tab === 'news' && sourceReview &&
          isTpsNewsroomRecord(sourceReview) &&
          getNewsroomAction(sourceReview) === 'update') {
        await approveTpsNewsroomRecord(sourceReview, record)
        return
      }


      if (
        tab ===
          'news' &&
        sourceReview &&
        (
          getNewsroomAction(
            sourceReview
          ) ===
            'update' ||
          getNewsroomAction(
            sourceReview
          ) ===
            'resolve'
        )
      ) {
        await approveLiveNewsroomRecord(
          sourceReview
        )


        return
      }


      if (
        tab ===
          'news' &&
        sourceReview &&
        isTpsNewsroomRecord(
          sourceReview
        )
      ) {
        await approveTpsNewsroomRecord(
          sourceReview,
          record
        )


        return
      }


      const existingTopEats = tab === 'new' && record.topEats === true
        ? records.find((item) => item.topEats === true &&
            topEatsKey(item.title, item.location || item.address) ===
            topEatsKey(record.title, record.location || record.address))
        : null

      let publishedRecord = {
        ...record,

        id: existingTopEats?.id || record.topEatsPublishedId || createAdminId(tab),

        city:
          cityKey,

        origin:
          'scraper',

        reviewSourceId:
          editingReviewId,

        createdAt:
          new Date()
            .toISOString(),
      }


      if (
        tab ===
          'news' &&
        cityKey ===
          'toronto'
      ) {
        const serverRecord =
          await publishNewsRecordOnServer(
            publishedRecord
          )


        if (
          !serverRecord
        ) {
          return
        }


        publishedRecord =
          serverRecord
      }


      if (
        tab ===
          'new' &&
        cityKey ===
          'toronto'
      ) {
        publishedRecord =
          await syncNewRecordForSave(
            publishedRecord
          )
      }


      persistRecords([
        publishedRecord,
        ...records.filter((item) => item.id !== publishedRecord.id),
      ])


      persistReview(
        reviewItems.filter(
          (item) =>
            item.id !==
            editingReviewId
        )
      )


      if (
        sourceReview
      ) {
        markScraperRecordProcessed(
          sourceReview,
          'edited-published'
        )


        await acknowledgePersistentNewsroom({
          record:
            sourceReview,

          outcome:
            'publish-approved',
        })
      }


      resetDraft()


      return
    }


    if (
      editingId
    ) {
      let updatedRecord = {
        ...record,

        id:
          editingId,
      }


      if (
        tab ===
          'news' &&
        cityKey ===
          'toronto'
      ) {
        const serverRecord =
          await publishNewsRecordOnServer(
            updatedRecord
          )


        if (
          !serverRecord
        ) {
          return
        }


        updatedRecord =
          serverRecord
      }


      if (
        tab ===
          'new' &&
        cityKey ===
          'toronto'
      ) {
        updatedRecord =
          await syncNewRecordForSave(
            updatedRecord
          )
      }


      persistRecords(
        records.map(
          (item) =>
            item.id ===
            editingId
              ? updatedRecord
              : item
        )
      )


      resetDraft()


      return
    }


    let nextRecord = {
      ...record,

      id:
        createAdminId(
          tab
        ),

      city:
        cityKey,

      createdAt:
        new Date()
          .toISOString(),

      origin:
        'manual',
    }


    if (
      tab ===
        'news' &&
      cityKey ===
        'toronto'
    ) {
      const serverRecord =
        await publishNewsRecordOnServer(
          nextRecord
        )


      if (
        !serverRecord
      ) {
        return
      }


      nextRecord =
        serverRecord
    }


    if (
      tab ===
        'new' &&
      cityKey ===
        'toronto'
    ) {
      nextRecord =
        await syncNewRecordForSave(
          nextRecord
        )
    }


    persistRecords([
      nextRecord,
      ...records,
    ])


    resetDraft()
  }


  // ==========================================================
  // EDIT
  // ==========================================================
  // EDIT
  // ==========================================================

  function editRecord(
    record
  ) {
    setEditingReviewId(
      null
    )


    setEditingId(
      record.id
    )


    const normalizedRecord =
      tab ===
      'historic'
        ? normalizeHistoricRecord(
            record
          )
        : normalizePinRecord(
            record
          )


    // NEWS editors always start from the same description shown on the
    // NEWSROOM card. For non-Fire records this helper returns the original
    // description unchanged; for Fire it removes CAD apparatus numbers and
    // converts unit codes into readable vehicle counts.
    const editableRecord = {
      ...normalizedRecord,

      description:
        tab ===
          'news'
          ? getAdminDisplayDescription(
              normalizedRecord
            )
          : normalizedRecord.description,
    }


    setDraft({
      ...makeDraft(
        tab,
        cityKey
      ),

      ...editableRecord,

      city:
        cityKey,
    })


    if (
      tab ===
        'historic'
    ) {
      window.requestAnimationFrame(
        () => {
          document
            .getElementById(
              'historic-entry-editor'
            )
            ?.scrollIntoView({
              behavior:
                'smooth',

              block:
                'start',
            })
        }
      )

      return
    }


    window.scrollTo({
      top:
        0,

      behavior:
        'smooth',
    })
  }


  function editReview(
    record
  ) {
    setEditingId(
      null
    )


    setEditingReviewId(
      record.id
    )


    const normalizedRecord =
      normalizePinRecord(
        record
      )


    // NEWS editors always start from the same description shown on the
    // NEWSROOM card. For non-Fire records this helper returns the original
    // description unchanged; for Fire it removes CAD apparatus numbers and
    // converts unit codes into readable vehicle counts.
    const editableRecord = {
      ...normalizedRecord,

      description:
        tab ===
          'news'
          ? getAdminDisplayDescription(
              normalizedRecord
            )
          : normalizedRecord.description,
    }


    setDraft({
      ...makeDraft(
        tab,
        cityKey
      ),

      ...editableRecord,

      id:
        '',

      city:
        cityKey,

      active:
        true,
    })


    window.scrollTo({
      top:
        0,

      behavior:
        'smooth',
    })
  }


  // ==========================================================
  // TPS NEWSROOM APPROVAL
  // ==========================================================

  async function approveTpsNewsroomRecord(
    reviewRecord,
    editedRecord =
      null
  ) {
    const latestReviewItems =
      getNewsReviewItems()
        .map(
          normalizePinRecord
        )


    const latestReviewRecord =
      latestReviewItems.find(
        (item) =>
          item.id ===
          reviewRecord.id
      ) ||
      normalizePinRecord(
        reviewRecord
      )


    let candidate =
      normalizePinRecord({
        ...latestReviewRecord,
        ...(editedRecord ||
          {}),

        id:
          latestReviewRecord.id,

        city:
          'toronto',

        type:
          'news',

        origin:
          'tps-email',

        newsroomSource:
          'tps-email',
      })


    const latestPublishedItems =
      getNewsItems()
        .map(
          normalizePinRecord
        )


    const latestCityRecords =
      latestPublishedItems.filter(
        (record) =>
          belongsToCity(
            record,
            'toronto'
          )
      )


    const existingIndex =
      latestCityRecords.findIndex(
        (publishedRecord) =>
          isTpsNewsroomRecord(
            publishedRecord
          ) &&
          (
            sameTpsIncident(
              publishedRecord,
              candidate
            ) ||
            sameTpsCase(
              publishedRecord,
              candidate
            )
          )
      )


    const existingPublished =
      existingIndex >=
        0
        ? latestCityRecords[
            existingIndex
          ]
        : null


    // Never let an older TPS email replace the newer approved case.
    // Compare official release dates, not attachments or approval times.
    const candidateReleaseTime = tpsOfficialReleaseDateMs(candidate)
    const publishedReleaseTime = tpsOfficialReleaseDateMs(existingPublished)
    if (
      existingPublished &&
      String(candidate.category || '').toLowerCase() !== 'located' &&
      Number.isFinite(candidateReleaseTime) &&
      Number.isFinite(publishedReleaseTime) &&
      candidateReleaseTime < publishedReleaseTime
    ) {
      window.alert(
        'This is an older TPS release for a case already published with a newer story. The public pin has not been changed.'
      )
      return
    }


    const isLocatedResolution =
      String(
        candidate.category ||
        ''
      )
        .toLowerCase() ===
        'located'


    const newsroomAction =
      isLocatedResolution
        ? 'resolve'
        : (
            candidate.newsroomAction ===
              'resolve' ||
            candidate.serverAction ===
              'resolve'
          )
          ? 'resolve'
          : (
              candidate.newsroomAction ===
                'update' ||
              existingPublished
            )
            ? 'update'
            : 'publish'


    if (
      newsroomAction ===
        'resolve'
    ) {
      let archivedRecord =
        null


      if (
        existingPublished
      ) {
        archivedRecord =
          await archiveNewsRecordOnServer(
            existingPublished,
            'official-source-resolution'
          )


        if (
          !archivedRecord
        ) {
          return
        }
      }


      const nextCityRecords =
        archivedRecord
          ? latestCityRecords.map(
              (
                publishedRecord
              ) =>
                (
                  isTpsNewsroomRecord(
                    publishedRecord
                  ) &&
                  sameTpsIncident(
                    publishedRecord,
                    candidate
                  )
                )
                  ? archivedRecord
                  : publishedRecord
            )
          : latestCityRecords


      persistRecords(
        nextCityRecords
      )


      const nextCityReview =
        latestReviewItems
          .filter(
            (item) =>
              belongsToCity(
                item,
                'toronto'
              )
          )
          .filter(
            (item) =>
              item.id !==
              latestReviewRecord.id
          )


      persistReview(
        nextCityReview
      )


      markTpsVersionProcessed(
        candidate,
        'resolved-approved'
      )


      await acknowledgePersistentNewsroom({
        record:
          latestReviewRecord,

        outcome:
          'resolved-approved',
      })


      if (
        editingReviewId ===
        latestReviewRecord.id
      ) {
        resetDraft()
      }


      return
    }


    if (
      isLocatedResolution &&
      existingPublished
    ) {
      candidate = {
        ...candidate,

        location:
          existingPublished.location ||
          candidate.location ||
          '',

        intersection:
          existingPublished.intersection ||
          existingPublished.location ||
          candidate.intersection ||
          candidate.location ||
          '',

        longitude:
          existingPublished.longitude,

        latitude:
          existingPublished.latitude,

        searchedLongitude:
          existingPublished.searchedLongitude ??
          existingPublished.longitude,

        searchedLatitude:
          existingPublished.searchedLatitude ??
          existingPublished.latitude,

        pinPositionMode:
          existingPublished.pinPositionMode ||
          'auto',

        imageUrl:
          '',
      }
    }


    if (
      existingPublished
    ) {
      const existingLocation =
        String(
          existingPublished.intersection ||
          existingPublished.location ||
          ''
        )
          .trim()
          .toLowerCase()


      const nextLocation =
        String(
          candidate.intersection ||
          candidate.location ||
          ''
        )
          .trim()
          .toLowerCase()


      if (
        existingLocation &&
        nextLocation &&
        existingLocation ===
          nextLocation &&
        hasRecordCoordinates(
          existingPublished
        ) &&
        !hasRecordCoordinates(
          candidate
        )
      ) {
        candidate = {
          ...candidate,

          longitude:
            existingPublished.longitude,

          latitude:
            existingPublished.latitude,

          searchedLongitude:
            existingPublished.searchedLongitude ??
            existingPublished.longitude,

          searchedLatitude:
            existingPublished.searchedLatitude ??
            existingPublished.latitude,

          pinPositionMode:
            existingPublished.pinPositionMode ||
            'auto',
        }
      }
    }


    if (
      !hasRecordCoordinates(
        candidate
      )
    ) {
      const searchValue =
        candidate.intersection ||
        candidate.location ||
        ''


      if (
        searchValue
      ) {
        try {
          const locationResults =
            await searchLocation({
              value:
                searchValue,

              city:
                CITIES.toronto,
            })


          const firstResult =
            locationResults?.[0]


          if (
            firstResult &&
            Number.isFinite(
              Number(
                firstResult.longitude
              )
            ) &&
            Number.isFinite(
              Number(
                firstResult.latitude
              )
            )
          ) {
            candidate = {
              ...candidate,

              location:
                firstResult.location ||
                candidate.location,

              intersection:
                firstResult.intersection ||
                candidate.intersection ||
                firstResult.name,

              longitude:
                Number(
                  firstResult.longitude
                ),

              latitude:
                Number(
                  firstResult.latitude
                ),

              searchedLongitude:
                Number(
                  firstResult.longitude
                ),

              searchedLatitude:
                Number(
                  firstResult.latitude
                ),

              pinPositionMode:
                'auto',
            }
          }
        }
        catch (
          error
        ) {
          console.warn(
            'TPS NEWSROOM LOCATION SEARCH FAILED:',
            error
          )
        }
      }
    }


    if (
      !hasRecordCoordinates(
        candidate
      )
    ) {
      window.alert(
        'Could not place this TPS item on the map. Click EDIT and choose its location before publishing.'
      )


      return
    }


    const now =
      new Date()
        .toISOString()


    const firstPublishedAt =
      existingPublished?.firstPublishedAt ||
      existingPublished?.publishedAt ||
      candidate.firstPublishedAt ||
      candidate.publishedAt ||
      now


    const isMissing =
      candidate.category ===
      'missing'


    const approvedSourceRecord =
      candidate.incomingRecord ||
      candidate


    let publishedRecord = {
      ...existingPublished,
      ...candidate,

      newsroomFirstSeenAt:
        existingPublished?.newsroomFirstSeenAt ||
        candidate.newsroomFirstSeenAt ||
        candidate.receivedAt ||
        candidate.queuedAt ||
        candidate.firstSeenAt ||
        now,

      firstSeenAt:
        existingPublished?.firstSeenAt ||
        candidate.firstSeenAt ||
        now,

      lastSeenAt:
        candidate.lastSeenAt ||
        now,

      lastCheckedAt:
        candidate.lastCheckedAt ||
        now,

      sourceUpdatedAt:
        candidate.sourceUpdatedAt ||
        existingPublished?.sourceUpdatedAt ||
        candidate.firstSeenAt ||
        now,

      sourceSnapshot:
        buildNewsroomSourceSnapshot(
          approvedSourceRecord
        ),

      sourceFingerprint:
        getNewsroomSourceFingerprint(
          approvedSourceRecord
        ),

      id:
        existingPublished?.id ||
        createAdminId(
          'news'
        ),

      // Preserve the existing public record's key across releases in the
      // same TPS case. Record the incoming email ID separately for auditing.
      externalId:
        existingPublished?.externalId || candidate.externalId,

      tpsLatestReleaseExternalId:
        candidate.externalId ||
        existingPublished?.tpsLatestReleaseExternalId ||
        '',

      city:
        'toronto',

      type:
        'news',

      active:
        true,

      origin:
        'tps-email',

      newsroomSource:
        'tps-email',

      tpsWorkflowAction:
        newsroomAction,

      reviewSourceId:
        latestReviewRecord.id,

      createdAt:
        existingPublished?.createdAt ||
        now,

      firstPublishedAt,

      expiresAt:
        isMissing
          ? ''
          : (
              existingPublished?.expiresAt ||
              candidate.expiresAt ||
              ''
            ),

      updatedAt:
        now,
    }


    delete publishedRecord.reviewStatus
    delete publishedRecord.receivedAt
    delete publishedRecord.newsroomAction
    delete publishedRecord.serverAction
    delete publishedRecord.action
    delete publishedRecord.previousRecord
    delete publishedRecord.incomingRecord
    delete publishedRecord.changedFields
    delete publishedRecord.targetId
    delete publishedRecord.targetExternalId
    delete publishedRecord.resolutionReason
    delete publishedRecord.missingPolls


    const serverPublishedRecord =
      await publishNewsRecordOnServer(
        publishedRecord
      )


    if (
      !serverPublishedRecord
    ) {
      return
    }


    publishedRecord =
      serverPublishedRecord


    const nextCityRecords =
      existingIndex >=
        0
        ? latestCityRecords.map(
            (
              record,
              index
            ) =>
              index ===
              existingIndex
                ? publishedRecord
                : record
          )
        : [
            publishedRecord,
            ...latestCityRecords,
          ]


    persistRecords(
      nextCityRecords
    )


    const nextCityReview =
      latestReviewItems
        .filter(
          (item) =>
            belongsToCity(
              item,
              'toronto'
            )
        )
        .filter(
          (item) =>
            item.id !==
            latestReviewRecord.id
        )


    persistReview(
      nextCityReview
    )


    markTpsVersionProcessed(
      candidate,
      existingPublished
        ? 'update-approved'
        : 'publish-approved'
    )


    await acknowledgePersistentNewsroom({
      record:
        latestReviewRecord,

      outcome:
        existingPublished
          ? 'update-approved'
          : 'publish-approved',
    })


    if (
      editingReviewId ===
      latestReviewRecord.id
    ) {
      resetDraft()
    }
  }


  // ==========================================================
  // PLACE NEWSROOM PIN
  // ==========================================================
  //
  // UPDATE already had a location-search path. NEW did not.
  // That split is why UPDATE records could become map pins while
  // ordinary NEW TTC / Fire records could be published with null
  // coordinates.
  //
  // NEW and UPDATE now use the same placement rule.
  //
  // ==========================================================

  function getNewsroomPlacementQueries(
    record
  ) {
    const values =
      []


    function add(
      value
    ) {
      const clean =
        String(
          value ||
          ''
        )
          .replace(
            /\s+/g,
            ' '
          )
          .trim()


      if (
        !clean
      ) {
        return
      }


      if (
        values.some(
          (
            existing
          ) =>
            existing.toLowerCase() ===
            clean.toLowerCase()
        )
      ) {
        return
      }


      values.push(
        clean
      )
    }


    add(
      record?.intersection
    )


    add(
      record?.location
    )


    const text =
      [
        record?.title,
        record?.description,
        record?.location,
        record?.intersection,
      ]
        .filter(
          Boolean
        )
        .join(
          ' '
        )


    // TTC alerts often name a station in the prose rather than in the
    // short location field. Give the geocoder a clean station query too.
    const stationMatches =
      text.match(
        /\b[A-Za-z0-9.'’\- ]{2,55}\s+Station\b/gi
      ) ||
      []


    stationMatches
      .slice(
        0,
        4
      )
      .forEach(
        add
      )


    // TTC detours commonly arrive as "X St at Y Ave" or "X St & Y Ave".
    // Pull that out of the full message in case the scraper's first
    // location phrase was less useful to the geocoder.
    const streetPattern =
      /\b([A-Za-z0-9.'’\- ]+?(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Gt|Gate|Way|Cres|Crescent|Trl|Trail|Hwy|Highway))\s+(?:at|&|and)\s+([A-Za-z0-9.'’\- ]+?(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Gt|Gate|Way|Cres|Crescent|Trl|Trail|Hwy|Highway))\b/gi


    let streetMatch


    while (
      (
        streetMatch =
          streetPattern.exec(
            text
          )
      ) &&
      values.length <
        8
    ) {
      add(
        (
          streetMatch[1] +
          ' & ' +
          streetMatch[2]
        )
      )
    }


    return values
  }


  async function searchArcgisNewsroomLocation({
    value,
    targetCity,
  }) {
    const clean =
      String(
        value ||
        ''
      )
        .replace(
          /\s+/g,
          ' '
        )
        .trim()


    if (
      clean.length <
        2 ||
      !targetCity
    ) {
      return null
    }


    const searchConfig =
      targetCity.search ||
      {}


    const bounds =
      searchConfig.bounds ||
      null


    const querySuffix =
      searchConfig.querySuffix ||
      targetCity.name ||
      'Toronto, Ontario, Canada'


    const rawCountryCode =
      String(
        searchConfig.countryCode ||
        'CA'
      )
        .trim()
        .toUpperCase()


    const countryCode =
      rawCountryCode ===
        'CA'
        ? 'CAN'
        : rawCountryCode


    const params =
      new URLSearchParams({
        f:
          'json',

        SingleLine:
          `${clean}, ${querySuffix}`,

        outFields:
          'Match_addr,Addr_type',

        outSR:
          '4326',

        maxLocations:
          '6',

        forStorage:
          'false',

        countryCode,
      })


    if (
      bounds &&
      Number.isFinite(
        Number(
          bounds.west
        )
      ) &&
      Number.isFinite(
        Number(
          bounds.south
        )
      ) &&
      Number.isFinite(
        Number(
          bounds.east
        )
      ) &&
      Number.isFinite(
        Number(
          bounds.north
        )
      )
    ) {
      params.set(
        'searchExtent',
        [
          bounds.west,
          bounds.south,
          bounds.east,
          bounds.north,
        ]
          .join(
            ','
          )
      )
    }


    const response =
      await fetch(
        (
          'https://geocode.arcgis.com/arcgis/rest/services/' +
          'World/GeocodeServer/findAddressCandidates?' +
          params.toString()
        )
      )


    if (
      !response.ok
    ) {
      throw new Error(
        (
          'ArcGIS location search failed · ' +
          response.status
        )
      )
    }


    const payload =
      await response.json()


    const candidates =
      Array.isArray(
        payload?.candidates
      )
        ? payload.candidates
        : []


    const valid =
      candidates
        .map(
          (
            candidate
          ) => {
            const longitude =
              Number(
                candidate?.location?.x
              )


            const latitude =
              Number(
                candidate?.location?.y
              )


            if (
              !Number.isFinite(
                longitude
              ) ||
              !Number.isFinite(
                latitude
              )
            ) {
              return null
            }


            if (
              bounds &&
              (
                longitude <
                  Number(
                    bounds.west
                  ) ||
                longitude >
                  Number(
                    bounds.east
                  ) ||
                latitude <
                  Number(
                    bounds.south
                  ) ||
                latitude >
                  Number(
                    bounds.north
                  )
              )
            ) {
              return null
            }


            return {
              name:
                candidate.address ||
                clean,

              location:
                candidate.address ||
                clean,

              intersection:
                candidate?.attributes?.Addr_type ===
                  'StreetInt'
                  ? (
                      candidate.address ||
                      clean
                    )
                  : '',

              longitude,

              latitude,

              score:
                Number(
                  candidate.score ||
                  0
                ),
            }
          }
        )
        .filter(
          Boolean
        )
        .sort(
          (
            a,
            b
          ) =>
            b.score -
            a.score
        )


    return (
      valid[0] ||
      null
    )
  }


  async function placeNewsroomPin(
    record
  ) {
    let candidate =
      normalizePinRecord(
        record
      )


    if (
      hasRecordCoordinates(
        candidate
      )
    ) {
      return candidate
    }


    const placementQueries =
      getNewsroomPlacementQueries(
        candidate
      )


    const targetCity =
      CITIES[
        candidate.city ||
        cityKey
      ] ||
      city


    for (
      const searchValue
      of placementQueries
    ) {
      let firstResult =
        null


      try {
        const locationResults =
          await searchLocation({
            value:
              searchValue,

            city:
              targetCity,
          })


        firstResult =
          locationResults?.[
            0
          ] ||
          null
      }
      catch (
        error
      ) {
        console.warn(
          'PRIMARY NEWSROOM LOCATION SEARCH FAILED:',
          searchValue,
          error
        )
      }


      if (
        !firstResult
      ) {
        try {
          firstResult =
            await searchArcgisNewsroomLocation({
              value:
                searchValue,

              targetCity,
            })
        }
        catch (
          error
        ) {
          console.warn(
            'ARCGIS NEWSROOM LOCATION SEARCH FAILED:',
            searchValue,
            error
          )
        }
      }


      if (
        !firstResult ||
        !Number.isFinite(
          Number(
            firstResult.longitude
          )
        ) ||
        !Number.isFinite(
          Number(
            firstResult.latitude
          )
        )
      ) {
        continue
      }


      candidate = {
        ...candidate,

        // Preserve the official wording. The geocoder supplies coordinates.
        location:
          candidate.location ||
          firstResult.location ||
          searchValue,

        intersection:
          candidate.intersection ||
          candidate.location ||
          firstResult.intersection ||
          firstResult.name ||
          searchValue,

        longitude:
          Number(
            firstResult.longitude
          ),

        latitude:
          Number(
            firstResult.latitude
          ),

        searchedLongitude:
          Number(
            firstResult.longitude
          ),

        searchedLatitude:
          Number(
            firstResult.latitude
          ),

        pinPositionMode:
          'auto',
      }


      return candidate
    }


    return candidate
  }


  // ==========================================================
  // AUTOMATIC OFFICIAL UPDATE / RESOLVE ACKNOWLEDGEMENT
  // ==========================================================
  //
  // UPDATE / RESOLVE cards are audit notices, not publication gates.
  //
  // The server applies an official factual update immediately to the
  // canonical public NEWS record, then leaves the corresponding card in
  // NEWSROOM so the editor can see exactly what changed.
  //
  // Acknowledging the card only clears the audit notice. It must never
  // re-apply, reject, geocode, archive, or otherwise mutate the public pin.
  //
  // NEW items still require normal editorial approval.
  //
  // ==========================================================

  async function approveLiveNewsroomRecord(
    reviewRecord
  ) {
    const latestReviewItems =
      getNewsReviewItems()
        .map(
          normalizePinRecord
        )


    const latestReviewRecord =
      latestReviewItems.find(
        (
          item
        ) =>
          item.id ===
          reviewRecord.id
      ) ||
      normalizePinRecord(
        reviewRecord
      )


    const action =
      getNewsroomAction(
        latestReviewRecord
      )


    if (
      action !==
        'update' &&
      action !==
        'resolve'
    ) {
      return false
    }


    // Pull the canonical server state first so the Admin published desk
    // and browser cache immediately reflect the update / resolution that
    // was already applied by the official-source pipeline.
    await refreshPublishedNewsFromServer({
      allowBootstrap:
        false,
    })


    const nextCityReview =
      latestReviewItems
        .filter(
          (
            item
          ) =>
            belongsToCity(
              item,
              cityKey
            )
        )
        .filter(
          (
            item
          ) =>
            item.id !==
            latestReviewRecord.id
        )


    persistReview(
      nextCityReview
    )


    if (
      isTpsNewsroomRecord(
        latestReviewRecord
      )
    ) {
      markTpsVersionProcessed(
        latestReviewRecord,
        action ===
          'resolve'
          ? 'resolve-acknowledged'
          : 'update-acknowledged'
      )
    }


    await acknowledgePersistentNewsroom({
      record:
        latestReviewRecord,

      outcome:
        action ===
          'resolve'
          ? 'resolve-acknowledged'
          : 'update-acknowledged',
    })


    if (
      editingReviewId ===
      latestReviewRecord.id
    ) {
      resetDraft()
    }


    return true
  }


  // ==========================================================
  // APPROVE
  // ==========================================================

  async function approveReview(
    reviewRecord
  ) {
    if (
      tab ===
        'new' &&
      isFarmersMarketRecord(
        reviewRecord
      )
    ) {
      const missingScheduleFields =
        getFarmersMarketMissingScheduleFields(
          reviewRecord
        )

      if (
        missingScheduleFields.length >
          0
      ) {
        window.alert(
          'This farmers market cannot be approved yet. Missing: ' +
          missingScheduleFields
            .map(
              formatFarmersMarketMissingField
            )
            .join(
              ', '
            )
        )

        return
      }
    }


    // Farmers' Markets publish server-first. Do not rewrite the giant
    // legacy elppa-geographic-new document as part of approval. Only
    // remove the review card after the dedicated Toronto NEW server
    // confirms the public market pin was saved.
    if (
      tab ===
        'new' &&
      isFarmersMarketRecord(
        reviewRecord
      )
    ) {
      const latestReviewItems =
        getNewReviewItems()
          .map(
            normalizePinRecord
          )


      const latestReviewRecord =
        latestReviewItems.find(
          (item) =>
            item.id ===
            reviewRecord.id
        ) ||
        normalizePinRecord(
          reviewRecord
        )


      setApprovingReviewId(
        latestReviewRecord.id
      )


      const publishedRecord =
        await syncNewRecordForSave(
          normalizePinRecord({
            ...latestReviewRecord,

            city:
              'toronto',

            type:
              'new',

            category:
              'market',

            communityType:
              'farmers-market',

            lifecycleOverride:
              'keep-live',

            active:
              true,
          })
        )


      if (
        !publishedRecord ||
        publishedRecord
          .serverSyncPending ===
          true
      ) {
        setApprovingReviewId(
          null
        )


        return
      }


      // Keep the just-published market visible in the current Admin
      // session without mirroring the old giant NEW browser document.
      setAllNewItems(
        (current) => {
          const existing =
            Array.isArray(
              current
            )
              ? current
              : []


          const identity =
            String(
              publishedRecord
                ?.externalId ||
              publishedRecord
                ?.sourceId ||
              ''
            )


          return [
            publishedRecord,
            ...existing.filter(
              (record) =>
                String(
                  record?.externalId ||
                  record?.sourceId ||
                  ''
                ) !==
                identity
            ),
          ]
        }
      )


      const nextCityReview =
        latestReviewItems
          .filter(
            (item) =>
              belongsToCity(
                item,
                cityKey
              )
          )
          .filter(
            (item) =>
              item.id !==
              latestReviewRecord.id
          )


      persistReview(
        nextCityReview
      )


      setApprovingReviewId(
        null
      )


      return
    }


    // Ordinary TPS UPDATE approvals replace their public case record;
    // official RESOLVE acknowledgements continue through the old path.
    if (tab === 'news' && isTpsNewsroomRecord(reviewRecord) &&
        getNewsroomAction(reviewRecord) === 'update') {
      await approveTpsNewsroomRecord(reviewRecord)
      return
    }


    if (
      tab ===
        'news' &&
      (
        getNewsroomAction(
          reviewRecord
        ) ===
          'update' ||
        getNewsroomAction(
          reviewRecord
        ) ===
          'resolve'
      )
    ) {
      await approveLiveNewsroomRecord(
        reviewRecord
      )


      return
    }


    if (
      tab ===
        'news' &&
      isTpsNewsroomRecord(
        reviewRecord
      )
    ) {
      await approveTpsNewsroomRecord(
        reviewRecord
      )


      return
    }


    const latestReviewItems =
      tab ===
      'news'
        ? getNewsReviewItems()
            .map(
              normalizePinRecord
            )
        : getNewReviewItems()
            .map(
              normalizePinRecord
            )


    const latestReviewRecord =
      latestReviewItems.find(
        (item) =>
          item.id ===
          reviewRecord.id
      ) ||
      normalizePinRecord(
        reviewRecord
      )


    let publishCandidate =
      normalizePinRecord(
        latestReviewRecord
      )


    if (
      tab ===
        'news'
    ) {
      setApprovingReviewId(
        latestReviewRecord.id
      )


      publishCandidate =
        await placeNewsroomPin(
          publishCandidate
        )


      if (
        !hasRecordCoordinates(
          publishCandidate
        )
      ) {
        // NEW is still NEW. Do not convert it into UPDATE, do not mark it
        // processed, and do not remove it from NEWSROOM.
        //
        // If the official wording cannot be auto-geocoded, open the normal
        // editor with the record intact so the editor can choose the pin
        // position and publish it manually.
        editReview(
          latestReviewRecord
        )


        setApprovingReviewId(
          null
        )


        window.alert(
          'This NEW item is valid, but its location could not be placed automatically. The editor is open so you can choose the pin location and publish it.'
        )


        return
      }
    }


    const latestPublishedItems =
      tab ===
        'news'
        ? getNewsItems()
            .map(
              normalizePinRecord
            )
        : getNewItems()
            .map(
              normalizePinRecord
            )


    const latestCityRecords =
      latestPublishedItems.filter(
        (record) =>
          belongsToCity(
            record,
            cityKey
          )
      )


    const now =
      new Date()
        .toISOString()


    const liveNewsSource =
      tab ===
        'news'
        ? (
            publishCandidate.incomingRecord ||
            publishCandidate
          )
        : null


    let publishedRecord = {
      ...makeDraft(
        tab,
        cityKey
      ),

      ...publishCandidate,

      ...(tab ===
        'news'
        ? {
            newsroomFirstSeenAt:
              publishCandidate.newsroomFirstSeenAt ||
              publishCandidate.receivedAt ||
              publishCandidate.queuedAt ||
              publishCandidate.firstSeenAt ||
              now,

            firstSeenAt:
              publishCandidate.firstSeenAt ||
              now,

            lastSeenAt:
              publishCandidate.lastSeenAt ||
              now,

            lastCheckedAt:
              publishCandidate.lastCheckedAt ||
              now,

            sourceUpdatedAt:
              publishCandidate.sourceUpdatedAt ||
              publishCandidate.firstSeenAt ||
              now,

            sourceSnapshot:
              buildNewsroomSourceSnapshot(
                liveNewsSource
              ),

            sourceFingerprint:
              getNewsroomSourceFingerprint(
                liveNewsSource
              ),
          }
        : {}),

      sourceUrl:
        normalizeSourceUrl(
          publishCandidate.sourceUrl
        ),

      id:
        createAdminId(
          tab
        ),

      city:
        cityKey,

      active:
        true,

      origin:
        'scraper',

      reviewSourceId:
        latestReviewRecord.id,

      createdAt:
        new Date()
          .toISOString(),

      updatedAt:
        new Date()
          .toISOString(),
    }


    delete publishedRecord.reviewStatus
    delete publishedRecord.receivedAt
    delete publishedRecord.newsroomAction
    delete publishedRecord.deliveryMode
    delete publishedRecord.previousRecord
    delete publishedRecord.incomingRecord
    delete publishedRecord.changedFields
    delete publishedRecord.targetId
    delete publishedRecord.targetExternalId
    delete publishedRecord.resolutionReason
    delete publishedRecord.missingPolls


    if (
      tab ===
        'news' &&
      cityKey ===
        'toronto'
    ) {
      const serverRecord =
        await publishNewsRecordOnServer(
          publishedRecord
        )


      if (
        !serverRecord
      ) {
        setApprovingReviewId(
          null
        )


        return
      }


      publishedRecord =
        serverRecord
    }


    if (
      tab ===
        'new' &&
      cityKey ===
        'toronto'
    ) {
      publishedRecord =
        await syncNewRecordForSave(
          publishedRecord
        )
    }


    persistRecords([
      publishedRecord,
      ...latestCityRecords,
    ])


    const nextCityReview =
      latestReviewItems
        .filter(
          (item) =>
            belongsToCity(
              item,
              cityKey
            )
        )
        .filter(
          (item) =>
            item.id !==
            latestReviewRecord.id
        )


    persistReview(
      nextCityReview
    )


    markScraperRecordProcessed(
      latestReviewRecord,
      'approved'
    )


    await acknowledgePersistentNewsroom({
      record:
        latestReviewRecord,

      outcome:
        'publish-approved',
    })


    setApprovingReviewId(
      null
    )
  }


  // ==========================================================
  // REJECT
  // ==========================================================

  async function rejectReview(
    reviewRecord
  ) {
    const isTps =
      tab ===
        'news' &&
      isTpsNewsroomRecord(
        reviewRecord
      )


    const newsroomAction =
      tab ===
        'news'
        ? getNewsroomAction(
            reviewRecord
          )
        : 'new'


    const confirmText =
      isTps
        ? 'Reject this TPS newsroom item?'
        : newsroomAction ===
            'update'
          ? 'Reject this update?'
          : newsroomAction ===
              'resolve'
            ? 'Reject this close request and keep the pin live?'
            : 'Reject this scraped item?'


    if (
      !window.confirm(
        confirmText
      )
    ) {
      return
    }


    const isFarmersMarket =
      tab ===
        'new' &&
      isFarmersMarketRecord(
        reviewRecord
      )


    // Farmers' Market rejection is authoritative in the dedicated
    // server-side source ledger. Do not add it to generic scraper
    // processed history.
    if (
      isFarmersMarket
    ) {
      try {
        const response =
          await fetch(
            FARMERS_MARKETS_REJECT_ENDPOINT,
            {
              method:
                'POST',

              headers: {
                'Content-Type':
                  'application/json',

                Accept:
                  'application/json',
              },

              body:
                JSON.stringify({
                  sourceId:
                    reviewRecord.sourceId,
                }),
            }
          )


        const payload =
          await response.json()


        if (
          !response.ok ||
          payload?.ok !==
            true
        ) {
          throw new Error(
            payload?.error ||
            (
              'Farmers market rejection failed · ' +
              response.status
            )
          )
        }
      }
      catch (
        error
      ) {
        console.warn(
          'FARMERS MARKETS · REJECT PERSIST FAILED:',
          error
        )


        window.alert(
          'This farmers market was not rejected because the server could not save the rejection. Please try again.'
        )


        return
      }


      persistReview(
        reviewItems.filter(
          (item) =>
            item.id !==
            reviewRecord.id
        )
      )


      if (
        editingReviewId ===
        reviewRecord.id
      ) {
        resetDraft()
      }


      return
    }


    if (
      isTps
    ) {
      markTpsVersionProcessed(
        reviewRecord,
        newsroomAction ===
          'new'
          ? 'new-rejected'
          : 'rejected'
      )
    }


    persistReview(
      reviewItems.filter(
        (item) =>
          item.id !==
          reviewRecord.id
      )
    )


    // NEW records use the original processed-history behavior.
    //
    // UPDATE / RESOLVE records deliberately do NOT mark the base
    // externalId as permanently processed. The underlying live pin
    // must remain eligible for future official changes.
    if (
      isTps ||
      newsroomAction ===
        'new'
    ) {
      markScraperRecordProcessed(
        reviewRecord,
        'rejected'
      )
    }


    if (
      tab ===
        'new' &&
      String(
        reviewRecord?.communityType ||
        ''
      )
        .toLowerCase() ===
        'farmers-market' &&
      reviewRecord?.sourceId
    ) {
      try {
        await fetch(
          FARMERS_MARKETS_REJECT_ENDPOINT,
          {
            method:
              'POST',

            headers: {
              'Content-Type':
                'application/json',

              Accept:
                'application/json',
            },

            body:
              JSON.stringify({
                sourceId:
                  reviewRecord.sourceId,
              }),
          }
        )
      }
      catch (
        error
      ) {
        console.warn(
          'FARMERS MARKETS · REJECT PERSIST FAILED:',
          error
        )
      }
    }


    await acknowledgePersistentNewsroom({
      record:
        reviewRecord,

      outcome:
        newsroomAction ===
          'resolve'
          ? 'resolve-rejected'
          : newsroomAction ===
              'update'
            ? 'update-rejected'
            : 'new-rejected',
    })


    if (
      editingReviewId ===
      reviewRecord.id
    ) {
      resetDraft()
    }
  }


  // ==========================================================
  // DELETE
  // ==========================================================

  async function deleteRecord(
    id
  ) {
    const target =
      records.find(
        (
          item
        ) =>
          item.id ===
          id
      ) ||
      null


    const isNews =
      tab ===
        'news'


    const isHistoric =
      tab ===
        'historic'


    if (
      !window.confirm(
        isNews
          ? 'Remove this NEWS pin from the live map? It will remain in the archive.'
          : (
              tab ===
                'new'
                ? 'Remove this NEW pin from the live map? It will remain in the archive.'
                : isHistoric
                  ? 'DELETE THIS HISTORIC PIN EVERYWHERE? To remove it from only one category/layer, edit the pin and uncheck that APPEARS IN box instead.'
                  : 'Delete this item?'
            )
      )
    ) {
      return
    }


    if (
      isNews &&
      cityKey ===
        'toronto' &&
      target
    ) {
      const archivedRecord =
        await archiveNewsRecordOnServer(
          target,
          'manual-remove'
        )


      if (
        !archivedRecord
      ) {
        return
      }


      persistRecords(
        records.map(
          (
            item
          ) =>
            item.id ===
              id
              ? archivedRecord
              : item
        )
      )


      await logPersistentNewsAction({
        action:
          'manual-archive',

        record:
          archivedRecord,
      })


      if (
        editingId ===
          id
      ) {
        resetDraft()
      }


      return
    }


    if (
      tab ===
        'new' &&
      cityKey ===
        'toronto' &&
      target &&
      getNewServerSubtype(
        target
      )
    ) {
      const archivedRecord =
        await syncNewRecordForArchive(
          target,
          'manual-remove'
        )


      persistRecords(
        records.map(
          (
            item
          ) =>
            item.id ===
              id
              ? archivedRecord
              : item
        )
      )


      if (
        editingId ===
          id
      ) {
        resetDraft()
      }


      return
    }


    persistRecords(
      records.filter(
        (item) =>
          item.id !==
          id
      )
    )


    if (
      target
    ) {
      await logPersistentNewsAction({
        action:
          'manual-delete',

        record:
          target,
      })
    }


    if (
      editingId ===
      id
    ) {
      resetDraft()
    }
  }

  // ==========================================================
  // PUBLISH / UNPUBLISH
  // ==========================================================

  async function toggleRecord(
    id
  ) {
    const target =
      records.find(
        (
          item
        ) =>
          item.id ===
          id
      ) ||
      null


    if (
      !target
    ) {
      return
    }


    const nextActive =
      target.active ===
        false


    let updatedRecord = {
      ...target,

      active:
        nextActive,

      manuallyUnpublishedAt:
        nextActive
          ? ''
          : new Date()
              .toISOString(),

      manuallyRepublishedAt:
        nextActive
          ? new Date()
              .toISOString()
          : (
              target.manuallyRepublishedAt ||
              ''
            ),
    }


    if (
      tab ===
        'news' &&
      cityKey ===
        'toronto'
    ) {
      const serverRecord =
        nextActive
          ? await publishNewsRecordOnServer(
              updatedRecord
            )
          : await archiveNewsRecordOnServer(
              updatedRecord,
              'manual-unpublish'
            )


      if (
        !serverRecord
      ) {
        return
      }


      updatedRecord =
        serverRecord
    }


    if (
      tab ===
        'new' &&
      cityKey ===
        'toronto' &&
      getNewServerSubtype(
        updatedRecord
      )
    ) {
      updatedRecord =
        nextActive
          ? await syncNewRecordForSave(
              updatedRecord
            )
          : await syncNewRecordForArchive(
              updatedRecord,
              'manual-unpublish'
            )
    }


    persistRecords(
      records.map(
        (
          item
        ) =>
          item.id ===
            id
            ? updatedRecord
            : item
      )
    )


    await logPersistentNewsAction({
      action:
        nextActive
          ? 'manual-publish'
          : 'manual-unpublish',

      record:
        updatedRecord,
    })
  }


  // ==========================================================
  // LABELS
  // ==========================================================

  function formHeading() {
    if (
      editingReviewId
    ) {
      const sourceReview =
        reviewItems.find(
          (
            item
          ) =>
            item.id ===
            editingReviewId
        )


      const action =
        tab ===
          'news' &&
        sourceReview
          ? getNewsroomAction(
              sourceReview
            )
          : 'new'


      if (
        action ===
          'update'
      ) {
        return 'OFFICIAL UPDATE · ALREADY APPLIED'
      }


      if (
        action ===
          'resolve'
      ) {
        return 'OFFICIAL RESOLUTION · ALREADY APPLIED'
      }


      if (
        tab ===
          'new' &&
        sourceReview &&
        isNowServingLead(
          sourceReview
        )
      ) {
        return 'EDIT RESTAURANT LEAD'
      }


      return (
        `REVIEW + PUBLISH ${tabLabel(tab)}`
      )
    }


    if (
      editingId
    ) {
      return (
        `EDIT ${tabLabel(tab)}`
      )
    }


    return (
      `ADD ${tabLabel(tab)}`
    )
  }


  function formSubmitLabel() {
    if (
      editingReviewId
    ) {
      const sourceReview =
        reviewItems.find(
          (
            item
          ) =>
            item.id ===
            editingReviewId
        )


      const action =
        tab ===
          'news' &&
        sourceReview
          ? getNewsroomAction(
              sourceReview
            )
          : 'new'


      if (
        action ===
          'update'
      ) {
        return 'ACKNOWLEDGE'
      }


      if (
        action ===
          'resolve'
      ) {
        return 'ACKNOWLEDGE'
      }


      if (
        tab ===
          'new' &&
        sourceReview &&
        isNowServingLead(
          sourceReview
        )
      ) {
        return 'PUBLISH NEW BUSINESS'
      }


      return 'PUBLISH REVIEW'
    }


    if (
      tab ===
      'historic'
    ) {
      if (
        editingId
      ) {
        return draft.active ===
          false
          ? 'SAVE DRAFT CHANGES'
          : 'SAVE CHANGES'
      }


      return 'SAVE DRAFT'
    }


    if (
      editingId
    ) {
      return 'SAVE CHANGES'
    }


    return 'PUBLISH'
  }


  function historicDateLabel(
    record
  ) {
    const normalized =
      normalizeHistoricRecord(
        record
      )


    if (
      normalized.timeMode ===
      'range'
    ) {
      return (
        `${normalized.startYear || '?'}` +
        '–' +
        `${normalized.endYear || '?'}`
      )
    }


    if (
      normalized.timeMode ===
      'present'
    ) {
      return (
        `${normalized.startYear || normalized.year || '?'}` +
        '–PRESENT'
      )
    }


    return (
      normalized.year ||
      '?'
    )
  }


  const hasPinLocation =
    hasRecordCoordinates(
      draft
    )


  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <main
      className="admin-room"
      style={{
        position:
          'fixed',

        inset:
          0,

        width:
          '100vw',

        height:
          '100vh',

        overflowX:
          'auto',

        overflowY:
          'auto',

        WebkitOverflowScrolling:
          'touch',
      }}
    >
      <header className="admin-header">
        <div>
          <div className="admin-eyebrow">
            ELPPA
          </div>

          <h1 className="admin-title">
            GEOGRAPHIC ADMIN
          </h1>
        </div>

        <a
          className="admin-map-link"
          href="/"
        >
          ← MAP
        </a>
      </header>


      <section className="admin-city-shell">
        <div className="admin-city-current">
          <div className="admin-city-label">
            WORKING IN
          </div>

          <select
            className="admin-city-select"
            value={
              cityKey
            }
            onChange={
              (event) =>
                changeCity(
                  event.target.value
                )
            }
          >
            {cityKeys.map(
              (key) => (
                <option
                  key={
                    key
                  }
                  value={
                    key
                  }
                >
                  {
                    CITIES[
                      key
                    ].name
                  }
                </option>
              )
            )}
          </select>
        </div>


        <div className="admin-attention">
          <div className="admin-city-label">
            NEEDS ATTENTION
          </div>

          <div className="admin-attention-cities">
            {attentionByCity.map(
              (item) => (
                <button
                  type="button"
                  className={
                    item.cityKey ===
                    cityKey
                      ? 'admin-attention-city admin-attention-city-active'
                      : 'admin-attention-city'
                  }
                  key={
                    item.cityKey
                  }
                  onClick={() =>
                    changeCity(
                      item.cityKey
                    )
                  }
                >
                  <span className="admin-attention-name">
                    {
                      item.city.name
                    }
                  </span>

                  <span className="admin-attention-breakdown">
                    NEWS {item.news}
                    {' · '}
                    NEW {item.newCount}
                  </span>

                  <strong>
                    {
                      item.total
                    }
                  </strong>
                </button>
              )
            )}
          </div>
        </div>
      </section>


      <nav className="admin-tabs">
        <button
          type="button"
          className={
            tab ===
            'news'
              ? 'admin-tab admin-tab-active'
              : 'admin-tab'
          }
          onClick={() =>
            changeTab(
              'news'
            )
          }
        >
          NEWS

          <span>
            {newsItems.length}
            {' / '}
            {newsReviewItems.length}
          </span>
        </button>


        <button
          type="button"
          className={
            tab ===
            'new'
              ? 'admin-tab admin-tab-active'
              : 'admin-tab'
          }
          onClick={() =>
            changeTab(
              'new'
            )
          }
        >
          NEW

          <span>
            {newItems.length}
            {' / '}
            {newReviewItems.length}
          </span>
        </button>


        <button
          type="button"
          className={
            tab ===
            'historic'
              ? 'admin-tab admin-tab-active'
              : 'admin-tab'
          }
          onClick={() =>
            changeTab(
              'historic'
            )
          }
        >
          HISTORIC

          <span>
            {
              historicItems.length
            }
          </span>
        </button>
      </nav>


      <div className="admin-layout">
        <section className="admin-editor">
          {tab ===
            'historic' && (
            <>
                <div className="admin-field admin-field-wide">
                  <span>
                    HISTORIC COLLECTIONS · CATEGORY → LAYER → ENTRIES
                  </span>

                  <div
                    style={{
                      border:
                        '1px solid rgba(0,0,0,0.18)',

                      padding:
                        '14px',

                      display:
                        'grid',

                      gap:
                        '14px',
                    }}
                  >
                    <div className="admin-record-meta">
                      {
                        historicItems.length
                      } PINS · {
                        cityHistoricCategories.length
                      } CATEGORIES · {
                        cityHistoricLayers.length
                      } LAYERS
                    </div>


                    <div className="admin-record-meta">
                      PICK A CATEGORY, THEN A LAYER. ONLY THAT LAYER'S ENTRIES APPEAR BELOW. JSON IMPORTS AUTO-OPEN THE CATEGORY + LAYER THEY JUST CREATED OR UPDATED.
                    </div>


                    <div className="admin-form-actions">
                      <button
                        type="button"
                        className="admin-save"
                        onClick={
                          startNewHistoricCategory
                        }
                      >
                        + NEW CATEGORY
                      </button>

                      <button
                        type="button"
                        className="admin-save"
                        disabled={
                          !selectedHistoricCategoryKey
                        }
                        onClick={
                          startNewHistoricLayer
                        }
                      >
                        + NEW LAYER
                      </button>

                      <button
                        type="button"
                        className="admin-save"
                        onClick={() =>
                          setHistoricBulkImportOpen(
                            (
                              current
                            ) =>
                              !current
                          )
                        }
                      >
                        {historicBulkImportOpen
                          ? 'CLOSE JSON IMPORT'
                          : 'JSON BULK IMPORT'}
                      </button>

                      <button
                        type="button"
                        className="admin-cancel"
                        onClick={
                          downloadHistoricMigrationSnapshot
                        }
                      >
                        DOWNLOAD HISTORIC BACKUP
                      </button>
                    </div>


                    {historicBulkImportOpen && (
                      <div
                        style={{
                          border:
                            '1px solid rgba(0,0,0,0.18)',

                          padding:
                            '12px',
                        }}
                      >
                        <div
                          style={{
                            fontWeight:
                              700,

                            marginBottom:
                              '6px',
                          }}
                        >
                          HISTORIC JSON IMPORT
                        </div>

                        <div
                          className="admin-record-meta"
                          style={{
                            marginBottom:
                              '8px',
                          }}
                        >
                          JSON → CATEGORY → LAYER → PINS. IMPORTED COLLECTIONS APPEAR IN THIS LIBRARY IMMEDIATELY. SET shareExisting TO true TO ADD EXISTING PINS TO ANOTHER LAYER WITHOUT CREATING COPIES.
                        </div>

                        <textarea
                          value={
                            historicBulkImportText
                          }
                          onChange={
                            (
                              event
                            ) => {
                              setHistoricBulkImportText(
                                event.target.value
                              )

                              setHistoricBulkImportStatus(
                                ''
                              )
                            }
                          }
                          rows={
                            12
                          }
                          placeholder='{"category":{"title":"CITY / INDUSTRY","pinIcon":"factory"},"layer":{"title":"INDUSTRIAL TORONTO","pinIcon":"factory"},"publish":true,"publishCollection":true,"pins":[]}'
                          style={{
                            width:
                              '100%',

                            boxSizing:
                              'border-box',
                          }}
                        />

                        <div
                          className="admin-form-actions"
                          style={{
                            marginTop:
                              '8px',
                          }}
                        >
                          <button
                            type="button"
                            className="admin-save"
                            disabled={
                              historicBulkImportRunning
                            }
                            onClick={
                              importHistoricBulkJson
                            }
                          >
                            {historicBulkImportRunning
                              ? 'IMPORTING…'
                              : 'IMPORT HISTORIC JSON'}
                          </button>
                        </div>

                        {historicBulkImportStatus && (
                          <div
                            className="admin-record-meta"
                            style={{
                              marginTop:
                                '8px',
                            }}
                          >
                            {
                              historicBulkImportStatus
                            }
                          </div>
                        )}
                      </div>
                    )}


                    {historicCategoryEditorOpen && (
                      <div
                        style={{
                          border:
                            '1px solid rgba(0,0,0,0.18)',

                          padding:
                            '12px',

                          display:
                            'grid',

                          gridTemplateColumns:
                            'repeat(2, minmax(0, 1fr))',

                          gap:
                            '8px',
                        }}
                      >
                        <div
                          style={{
                            gridColumn:
                              '1 / -1',

                            fontWeight:
                              700,
                          }}
                        >
                          {historicCategoryEditingId
                            ? 'EDIT CATEGORY'
                            : 'NEW CATEGORY'}
                        </div>

                        <label className="admin-field">
                          <span>
                            CATEGORY NAME
                          </span>

                          <input
                            value={
                              historicCategoryDraft.title
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricCategoryDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    title:
                                      event.target.value,
                                  })
                                )
                            }
                          />
                        </label>

                        <label className="admin-field">
                          <span>
                            CATEGORY ICON
                          </span>

                          <select
                            value={
                              historicCategoryDraft.pinIcon
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricCategoryDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    pinIcon:
                                      event.target.value,
                                  })
                                )
                            }
                          >
                            {HISTORIC_PIN_ICONS.map(
                              (
                                icon
                              ) => (
                                <option
                                  key={
                                    icon.id
                                  }
                                  value={
                                    icon.id
                                  }
                                >
                                  {
                                    `${icon.emoji} ${icon.label}`
                                  }
                                </option>
                              )
                            )}
                          </select>
                        </label>

                        <label className="admin-field">
                          <span>
                            STATUS
                          </span>

                          <select
                            value={
                              historicCategoryDraft.status
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricCategoryDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    status:
                                      event.target.value,
                                  })
                                )
                            }
                          >
                            <option value="published">
                              PUBLISHED
                            </option>

                            <option value="draft">
                              DRAFT
                            </option>
                          </select>
                        </label>

                        <label className="admin-field">
                          <span>
                            DISPLAY ORDER
                          </span>

                          <input
                            type="number"
                            value={
                              historicCategoryDraft.displayOrder
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricCategoryDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    displayOrder:
                                      event.target.value,
                                  })
                                )
                            }
                          />
                        </label>

                        <label className="admin-field admin-field-wide">
                          <span>
                            DESCRIPTION
                          </span>

                          <textarea
                            rows="2"
                            value={
                              historicCategoryDraft.description
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricCategoryDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    description:
                                      event.target.value,
                                  })
                                )
                            }
                          />
                        </label>

                        <div
                          className="admin-form-actions"
                          style={{
                            gridColumn:
                              '1 / -1',
                          }}
                        >
                          <button
                            type="button"
                            className="admin-save"
                            onClick={
                              saveHistoricCategoryDefinition
                            }
                          >
                            SAVE CATEGORY
                          </button>

                          <button
                            type="button"
                            className="admin-cancel"
                            onClick={
                              resetHistoricCategoryDraft
                            }
                          >
                            CANCEL
                          </button>
                        </div>
                      </div>
                    )}


                    <div
                      style={{
                        display:
                          'grid',

                        gridTemplateColumns:
                          'minmax(0, 1fr) auto',

                        gap:
                          '8px',

                        alignItems:
                          'end',
                      }}
                    >
                      <label className="admin-field">
                        <span>
                          CATEGORY
                        </span>

                        <select
                          value={
                            selectedHistoricCategoryId
                          }
                          onChange={
                            (
                              event
                            ) =>
                              chooseHistoricCategoryForLibrary(
                                event.target.value
                              )
                          }
                        >
                          <option value="">
                            ALL CATEGORIES · {historicItems.length} PINS
                          </option>

                          {cityHistoricCategories.map(
                            (
                              category
                            ) => {
                              const categoryLayers =
                                cityHistoricLayers.filter(
                                  (layer) =>
                                    layer.categoryId ===
                                      category.id
                                )
                                  .length

                              const categoryPins =
                                historicItems.filter(
                                  (record) =>
                                    historicRecordHasCategory(
                                      record,
                                      category.id,
                                      cityHistoricLayers
                                    )
                                )
                                  .length

                              return (
                                <option
                                  key={
                                    category.id
                                  }
                                  value={
                                    category.id
                                  }
                                >
                                  {
                                    getHistoricPinIcon(
                                      category.pinIcon ||
                                      'map-pin'
                                    ).emoji
                                  } {
                                    category.title
                                  } · {categoryLayers} LAYERS · {categoryPins} PINS
                                </option>
                              )
                            }
                          )}
                        </select>
                      </label>


                      {selectedHistoricCategory && (
                        <div className="admin-form-actions">
                          <button
                            type="button"
                            onClick={() =>
                              startEditHistoricCategory(
                                selectedHistoricCategory
                              )
                            }
                          >
                            EDIT
                          </button>

                          <button
                            type="button"
                            className="admin-review-reject"
                            onClick={() =>
                              deleteHistoricCategoryDefinition(
                                selectedHistoricCategory
                              )
                            }
                          >
                            DELETE
                          </button>
                        </div>
                      )}
                    </div>


                    {historicLayerEditorOpen && (
                      <div
                        style={{
                          border:
                            '1px solid rgba(0,0,0,0.18)',

                          padding:
                            '12px',

                          display:
                            'grid',

                          gridTemplateColumns:
                            'repeat(2, minmax(0, 1fr))',

                          gap:
                            '8px',
                        }}
                      >
                        <div
                          style={{
                            gridColumn:
                              '1 / -1',

                            fontWeight:
                              700,
                          }}
                        >
                          {historicLayerEditingId
                            ? 'EDIT LAYER'
                            : 'NEW LAYER'}
                          {' · '}
                          {
                            selectedHistoricCategory?.title ||
                            'NO CATEGORY'
                          }
                        </div>

                        <label className="admin-field">
                          <span>
                            LAYER NAME
                          </span>

                          <input
                            value={
                              historicLayerDraft.title
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricLayerDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    title:
                                      event.target.value,
                                  })
                                )
                            }
                          />
                        </label>

                        <label className="admin-field">
                          <span>
                            LAYER ICON
                          </span>

                          <select
                            value={
                              historicLayerDraft.pinIcon
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricLayerDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    pinIcon:
                                      event.target.value,
                                  })
                                )
                            }
                          >
                            {HISTORIC_PIN_ICONS.map(
                              (
                                icon
                              ) => (
                                <option
                                  key={
                                    icon.id
                                  }
                                  value={
                                    icon.id
                                  }
                                >
                                  {
                                    `${icon.emoji} ${icon.label}`
                                  }
                                </option>
                              )
                            )}
                          </select>
                        </label>

                        <label className="admin-field">
                          <span>
                            STATUS
                          </span>

                          <select
                            value={
                              historicLayerDraft.status
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricLayerDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    status:
                                      event.target.value,
                                  })
                                )
                            }
                          >
                            <option value="published">
                              PUBLISHED
                            </option>

                            <option value="draft">
                              DRAFT
                            </option>
                          </select>
                        </label>

                        <label className="admin-field">
                          <span>
                            DISPLAY ORDER
                          </span>

                          <input
                            type="number"
                            value={
                              historicLayerDraft.displayOrder
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricLayerDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    displayOrder:
                                      event.target.value,
                                  })
                                )
                            }
                          />
                        </label>

                        <label className="admin-field admin-field-wide">
                          <span>
                            DESCRIPTION
                          </span>

                          <textarea
                            rows="2"
                            value={
                              historicLayerDraft.description
                            }
                            onChange={
                              (
                                event
                              ) =>
                                setHistoricLayerDraft(
                                  (
                                    current
                                  ) => ({
                                    ...current,

                                    description:
                                      event.target.value,
                                  })
                                )
                            }
                          />
                        </label>

                        <div
                          className="admin-form-actions"
                          style={{
                            gridColumn:
                              '1 / -1',
                          }}
                        >
                          <button
                            type="button"
                            className="admin-save"
                            onClick={
                              saveHistoricLayerDefinition
                            }
                          >
                            SAVE LAYER
                          </button>

                          <button
                            type="button"
                            className="admin-cancel"
                            onClick={
                              resetHistoricLayerDraft
                            }
                          >
                            CANCEL
                          </button>
                        </div>
                      </div>
                    )}


                    <div
                      style={{
                        display:
                          'grid',

                        gridTemplateColumns:
                          'minmax(0, 1fr) auto',

                        gap:
                          '8px',

                        alignItems:
                          'end',
                      }}
                    >
                      <label className="admin-field">
                        <span>
                          SUBCATEGORY / LAYER
                        </span>

                        <select
                          value={
                            selectedHistoricLayerId
                          }
                          onChange={
                            (
                              event
                            ) =>
                              chooseHistoricLayerForLibrary(
                                event.target.value
                              )
                          }
                        >
                          <option value="">
                            ALL LAYERS
                          </option>

                          {selectedCategoryHistoricLayers.map(
                            (
                              layer
                            ) => {
                              const layerPins =
                                historicItems.filter(
                                  (record) =>
                                    historicRecordHasLayer(
                                      record,
                                      layer.id
                                    )
                                )
                                  .length

                              return (
                                <option
                                  key={
                                    layer.id
                                  }
                                  value={
                                    layer.id
                                  }
                                >
                                  {
                                    getHistoricPinIcon(
                                      layer.pinIcon ||
                                      selectedHistoricCategory?.pinIcon ||
                                      'map-pin'
                                    ).emoji
                                  } {
                                    layer.title
                                  } · {layerPins} PINS
                                </option>
                              )
                            }
                          )}
                        </select>
                      </label>


                      {selectedHistoricLayer && (
                        <div className="admin-form-actions">
                          <button
                            type="button"
                            onClick={() =>
                              startEditHistoricLayer(
                                selectedHistoricLayer
                              )
                            }
                          >
                            EDIT
                          </button>

                          <button
                            type="button"
                            className="admin-review-reject"
                            onClick={() =>
                              deleteHistoricLayerDefinition(
                                selectedHistoricLayer
                              )
                            }
                          >
                            DELETE
                          </button>
                        </div>
                      )}
                    </div>




                    <div>
                      <div
                        style={{
                          display:
                            'grid',

                          gridTemplateColumns:
                            'minmax(180px, 1fr) auto',

                          gap:
                            '8px',

                          alignItems:
                            'center',

                          marginBottom:
                            '8px',
                        }}
                      >
                        <input
                          type="search"
                          value={
                            historicLibrarySearch
                          }
                          onChange={
                            (
                              event
                            ) =>
                              setHistoricLibrarySearch(
                                event.target.value
                              )
                          }
                          placeholder="Search Historic pins…"
                          aria-label="Search Historic pins"
                        />

                        <strong>
                          {
                            historicLibraryRecords.length
                          } PINS
                        </strong>
                      </div>

                      <div
                        style={{
                          display:
                            'grid',

                          gap:
                            '8px',

                          maxHeight:
                            '560px',

                          overflowY:
                            'auto',
                        }}
                      >
                        {historicLibraryRecords.length ===
                          0 && (
                          <div className="admin-empty">
                            NO HISTORIC PINS IN THIS VIEW.
                          </div>
                        )}

                        {historicLibraryRecords.map(
                          (
                            record
                          ) => {
                            const category =
                              historicCategories.find(
                                (item) =>
                                  item.id ===
                                  record.historicCategoryId
                              ) ||
                              null

                            const layer =
                              historicLayers.find(
                                (item) =>
                                  item.id ===
                                  record.historicLayerId
                              ) ||
                              null

                            const sharedLayers =
                              normalizeHistoricAdditionalLayerIds(
                                record.additionalHistoricLayerIds,
                                record.historicLayerId
                              )
                                .map(
                                  (layerId) =>
                                    historicLayers.find(
                                      (item) =>
                                        item.id ===
                                          layerId
                                    ) ||
                                    null
                                )
                                .filter(
                                  Boolean
                                )

                            return (
                              <article
                                className={
                                  record.active ===
                                    false
                                    ? 'admin-record admin-record-inactive'
                                    : 'admin-record'
                                }
                                key={
                                  record.id
                                }
                              >
                                <div className="admin-record-top">
                                  <span className="admin-record-type">
                                    {
                                      getHistoricPinIcon(
                                        record.pinIcon ||
                                        layer?.pinIcon ||
                                        category?.pinIcon ||
                                        'map-pin'
                                      ).emoji
                                    } {
                                      category?.title ||
                                      'UNCATEGORIZED'
                                    } → {
                                      layer?.title ||
                                      'NO LAYER'
                                    }
                                  </span>

                                  <span className="admin-record-status">
                                    {record.active ===
                                      false
                                      ? 'DRAFT'
                                      : 'LIVE'}
                                  </span>
                                </div>

                                <h2>
                                  {
                                    record.title
                                  }
                                </h2>

                                <div className="admin-record-meta">
                                  {
                                    historicDateLabel(
                                      record
                                    )
                                  }
                                  {' · '}
                                  {String(
                                    record.editorialStatus ||
                                    'researching'
                                  )
                                    .replace(
                                      /-/g,
                                      ' '
                                    )
                                    .toUpperCase()}
                                </div>

                                {sharedLayers.length >
                                  0 && (
                                  <div className="admin-record-meta">
                                    ALSO IN · {
                                      sharedLayers
                                        .map(
                                          (sharedLayer) => {
                                            const sharedCategory =
                                              historicCategories.find(
                                                (item) =>
                                                  item.id ===
                                                    sharedLayer.categoryId
                                              ) ||
                                              null


                                            return (
                                              `${sharedCategory?.title || 'HISTORIC'} → ` +
                                              `${sharedLayer.title}`
                                            )
                                          }
                                        )
                                        .join(
                                          ' · '
                                        )
                                    }
                                  </div>
                                )}

                                {(record.location ||
                                  record.intersection) && (
                                  <div className="admin-record-location">
                                    {
                                      record.location ||
                                      record.intersection
                                    }
                                  </div>
                                )}

                                <div
                                  className="admin-record-actions"
                                  style={{
                                    marginTop:
                                      '8px',
                                  }}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      editRecord(
                                        record
                                      )
                                    }
                                  >
                                    EDIT ENTRY
                                  </button>

                                  <button
                                    type="button"
                                    className={
                                      record.active ===
                                        false
                                        ? 'admin-review-approve'
                                        : 'admin-review-reject'
                                    }
                                    onClick={() =>
                                      toggleRecord(
                                        record.id
                                      )
                                    }
                                  >
                                    {record.active ===
                                      false
                                      ? 'PUBLISH'
                                      : 'UNPUBLISH'}
                                  </button>

                                  <button
                                    type="button"
                                    className="admin-review-reject"
                                    onClick={() =>
                                      deleteRecord(
                                        record.id
                                      )
                                    }
                                  >
                                    {tab ===
                                      'historic'
                                      ? 'DELETE PIN EVERYWHERE'
                                      : 'DELETE ENTRY'}
                                  </button>
                                </div>
                              </article>
                            )
                          }
                        )}
                      </div>
                    </div>
                  </div>
                </div>
            </>
          )}


          <div className="admin-section-heading">
            {
              formHeading()
            }

            {' · '}

            {
              city.name
            }
          </div>


          <form
            id={
              tab ===
                'historic'
                ? 'historic-entry-editor'
                : undefined
            }
            className="admin-form"
            onSubmit={
              saveDraft
            }
          >
            <label className="admin-field admin-field-wide">
              <span>
                TITLE
              </span>

              <input
                value={
                  draft.title
                }
                onChange={
                  (event) =>
                    updateDraft(
                      'title',
                      event.target.value
                    )
                }
                placeholder={
                  tab ===
                  'news'
                    ? 'What is happening?'
                    : tab ===
                        'new'
                      ? 'What is new or proposed?'
                      : 'What happened here?'
                }
              />
            </label>


            <label className="admin-field admin-field-wide">
              <span>
                DESCRIPTION
              </span>

              <textarea
                value={
                  draft.description
                }
                onChange={
                  (event) =>
                    updateDraft(
                      'description',
                      event.target.value
                    )
                }
                rows={
                  5
                }
                placeholder="Short description"
              />
            </label>


            {tab ===
              'news' && (
              <div className="admin-field admin-field-wide">
                <span>
                  TTC ROUTE
                </span>

                <div className="admin-pin-position-controls">
                  {!draft.ttcRouteEnabled && (
                    <button
                      type="button"
                      className="admin-pin-position-button"
                      onClick={
                        enableTtcRoute
                      }
                    >
                      MAKE TTC ROUTE
                    </button>
                  )}

                  {draft.ttcRouteEnabled && (
                    <>
                      <button
                        type="button"
                        className="admin-pin-position-button admin-pin-position-button-active"
                        disabled
                      >
                        ROUTE ON
                      </button>

                      <button
                        type="button"
                        className="admin-pin-position-button"
                        onClick={
                          undoLastTtcRouteStop
                        }
                        disabled={
                          normalizeTtcRouteStops(
                            draft.ttcRouteStops
                          ).length ===
                            0
                        }
                      >
                        UNDO LAST STOP
                      </button>

                      <button
                        type="button"
                        className="admin-pin-position-button"
                        onClick={
                          clearTtcRoute
                        }
                      >
                        CLEAR ROUTE
                      </button>
                    </>
                  )}
                </div>

                {draft.ttcRouteEnabled && (
                  <div className="admin-pin-position-note">
                    SEARCH FOR EACH STOP BELOW, OR CLICK THE MAP TO ADD STOPS IN ORDER. THE PUBLIC MAP WILL SHOW A BUS ICON AT EVERY STOP.
                  </div>
                )}
              </div>
            )}


            <div className="admin-field admin-field-wide">
              <span>
                LOCATION
              </span>

              <LocationSearch
                city={
                  city
                }
                value={
                  draft.location
                }
                selectedLocation={
                  draft
                }
                autoSearch={
                  Boolean(
                    editingReviewId &&
                    draft.location &&
                    !hasPinLocation
                  )
                }
                onChange={
                  changeLocationSearch
                }
                onSelect={
                  selectLocation
                }
              />

              {draft.intersection && (
                <div className="admin-location-intersection">
                  MAP LABEL · {
                    draft.intersection
                  }
                </div>
              )}
            </div>


            <div className="admin-field admin-field-wide">
              <span>
                {draft.ttcRouteEnabled
                  ? 'TTC ROUTE STOPS'
                  : 'PIN POSITION'}
              </span>

                {!draft.ttcRouteEnabled && (
                  <div className="admin-pin-position-controls">
                    <button
                      type="button"
                      className={
                        draft.pinPositionMode ===
                        'auto'
                          ? 'admin-pin-position-button admin-pin-position-button-active'
                          : 'admin-pin-position-button'
                      }
                      onClick={() =>
                        changePinPositionMode(
                          'auto'
                        )
                      }
                    >
                      AUTO
                    </button>

                    <button
                      type="button"
                      className={
                        draft.pinPositionMode ===
                        'custom'
                          ? 'admin-pin-position-button admin-pin-position-button-active'
                          : 'admin-pin-position-button'
                      }
                      onClick={() =>
                        changePinPositionMode(
                          'custom'
                        )
                      }
                    >
                      CUSTOM
                    </button>
                  </div>
                )}

                {draft.ttcRouteEnabled && (
                  <TtcRouteStopSearch
                    city={city}
                    stops={normalizeTtcRouteStops(draft.ttcRouteStops)}
                    onSelect={selectSearchedTtcRouteStop}
                  />
                )}

                <AdminPinMap
                  city={
                    city
                  }
                  longitude={
                    draft.longitude
                  }
                  latitude={
                    draft.latitude
                  }
                  draggable={
                    !draft.ttcRouteEnabled &&
                    draft.pinPositionMode ===
                      'custom'
                  }
                  onChange={
                    changeCustomPinPosition
                  }
                  routeMode={
                    draft.ttcRouteEnabled ===
                      true
                  }
                  routeStops={
                    normalizeTtcRouteStops(
                      draft.ttcRouteStops
                    )
                  }
                  onRouteStopsChange={
                    changeTtcRouteStops
                  }
                />

              <div className="admin-pin-position-note">
                {draft.ttcRouteEnabled
                  ? (
                      normalizeTtcRouteStops(
                        draft.ttcRouteStops
                      ).length >
                        0
                        ? (
                            `${normalizeTtcRouteStops(
                              draft.ttcRouteStops
                            ).length} ROUTE STOP` +
                            (
                              normalizeTtcRouteStops(
                                draft.ttcRouteStops
                              ).length ===
                                1
                                ? ''
                                : 'S'
                            ) +
                            ' · SEARCH ABOVE OR CLICK THE MAP TO ADD THE NEXT STOP.'
                          )
                        : 'SEARCH ABOVE OR CLICK THE MAP TO ADD THE START STOP.'
                    )
                  : (
                      draft.pinPositionMode ===
                      'custom'
                        ? (
                            hasPinLocation
                              ? 'CLICK THE MAP OR DRAG THE PIN TO ITS EXACT LOCATION.'
                              : 'CLICK THE MAP TO PLACE THE PIN.'
                          )
                        : (
                            hasPinLocation
                              ? 'USING THE SEARCHED LOCATION.'
                              : 'SEARCH FOR A LOCATION OR CHOOSE CUSTOM TO PLACE IT YOURSELF.'
                          )
                    )}
              </div>

              {draft.ttcRouteEnabled && (
                <div
                  style={{
                    display:
                      'grid',

                    gap:
                      '6px',

                    marginTop:
                      '10px',
                  }}
                >
                  {normalizeTtcRouteStops(
                    draft.ttcRouteStops
                  ).map(
                    (
                      stop,
                      index,
                      stops
                    ) => (
                      <div
                        key={
                          stop.id ||
                          index
                        }
                        style={{
                          display:
                            'grid',

                          gridTemplateColumns:
                            '70px minmax(0, 1fr) auto auto auto',

                          gap:
                            '5px',

                          alignItems:
                            'center',
                        }}
                      >
                        <strong
                          style={{
                            fontSize:
                              '8px',

                            letterSpacing:
                              '0.08em',
                          }}
                        >
                          {index ===
                            0
                              ? 'START'
                              : index ===
                                  stops.length -
                                    1
                                ? 'END'
                                : `STOP ${index + 1}`}
                        </strong>

                        <input
                          value={
                            stop.label ||
                            ''
                          }
                          onChange={
                            (event) =>
                              updateTtcRouteStopLabel(
                                index,
                                event.target.value
                              )
                          }
                          placeholder={
                            index ===
                              0
                              ? 'Start stop name'
                              : index ===
                                  stops.length -
                                    1
                                ? 'End stop name'
                                : 'Stop name'
                          }
                        />

                        <button
                          type="button"
                          className="admin-pin-position-button"
                          onClick={() =>
                            moveTtcRouteStop(
                              index,
                              -1
                            )
                          }
                          disabled={
                            index ===
                              0
                          }
                          title="Move stop earlier"
                        >
                          ↑
                        </button>

                        <button
                          type="button"
                          className="admin-pin-position-button"
                          onClick={() =>
                            moveTtcRouteStop(
                              index,
                              1
                            )
                          }
                          disabled={
                            index ===
                              stops.length -
                                1
                          }
                          title="Move stop later"
                        >
                          ↓
                        </button>

                        <button
                          type="button"
                          className="admin-pin-position-button"
                          onClick={() =>
                            removeTtcRouteStop(
                              index
                            )
                          }
                          title="Remove stop"
                        >
                          REMOVE
                        </button>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>


            {tab ===
              'news' && (
              <>
                <label className="admin-field">
                  <span>
                    CATEGORY
                  </span>

                  <select
                    value={
                      draft.category
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'category',
                          event.target.value
                        )
                    }
                  >
                    <option value="collision">
                      COLLISION
                    </option>

                    <option value="shooting">
                      SHOOTING / FIREARM
                    </option>

                    <option value="missing">
                      MISSING PERSON
                    </option>

                    <option value="road-closure">
                      ROAD CLOSURE
                    </option>

                    <option value="wanted">
                      WANTED PERSON
                    </option>

                    <option value="break-enter">
                      BREAK AND ENTER
                    </option>

                    <option value="mischief">
                      MISCHIEF
                    </option>

                    <option value="homicide">
                      HOMICIDE
                    </option>

                    <option value="sexual-assault">
                      SEXUAL ASSAULT
                    </option>

                    <option value="criminal-harassment">
                      CRIMINAL HARASSMENT
                    </option>

                    <option value="fraud">
                      FRAUD
                    </option>

                    <option value="arson">
                      ARSON
                    </option>

                    <option value="fire">
                      FIRE
                    </option>

                    <option value="ttc">
                      TTC
                    </option>

                    <option value="theft">
                      THEFT
                    </option>

                    <option value="police">
                      POLICE
                    </option>

                    <option value="stabbing">
                      STABBING
                    </option>

                    <option value="robbery">
                      ROBBERY
                    </option>

                    <option value="assault">
                      ASSAULT
                    </option>

                    <option value="city">
                      CITY
                    </option>

                    <option value="culture">
                      CULTURE
                    </option>

                    <option value="event">
                      EVENT
                    </option>

                    <option value="environment">
                      ENVIRONMENT
                    </option>

                    <option value="politics">
                      POLITICS
                    </option>

                    <option value="community">
                      COMMUNITY
                    </option>

                    <option value="transit">
                      TRANSIT
                    </option>
                  </select>
                </label>

                <label className="admin-field">
                  <span>
                    PUBLISHED
                  </span>

                  <input
                    type="date"
                    value={
                      toTorontoDateInputValue(
                        draft.publishedAt
                      )
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'publishedAt',
                          event.target.value
                        )
                    }
                  />
                </label>

                <label className="admin-field">
                  <span>
                    EXPIRES
                  </span>

                  <input
                    type="date"
                    value={
                      toTorontoDateInputValue(
                        draft.expiresAt
                      )
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'expiresAt',
                          event.target.value
                        )
                    }
                  />
                </label>

                {(draft.category === 'ttc' ||
                  draft.ttcRouteEnabled === true ||
                  /ttc|transit commission/i.test(String(draft.source || ''))) && (
                  <label className="admin-field">
                    <span>REMOVE TTC PIN AT (TORONTO TIME)</span>
                    <input
                      type="datetime-local"
                      value={(() => {
                        const stamp = draft.ttcRemoveAt
                        if (!stamp) return ''
                        const date = new Date(stamp)
                        if (!Number.isFinite(date.getTime())) return ''
                        const parts = new Intl.DateTimeFormat('en-CA', {
                          timeZone: 'America/Toronto',
                          year: 'numeric', month: '2-digit', day: '2-digit',
                          hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
                        }).formatToParts(date)
                        const get = (name) => parts.find((part) => part.type === name)?.value || ''
                        return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
                      })()}
                      onChange={(event) => {
                        const local = event.target.value
                        if (!local) {
                          updateDraft('ttcRemoveAt', '')
                          return
                        }
                        // Use the selected Toronto wall-clock time, not the
                        // viewer computer's local timezone.
                        const target = new Date(`${local}:00Z`)
                        const getTorontoWallTime = (instant) => {
                          const fields = new Intl.DateTimeFormat('en-CA', {
                            timeZone: 'America/Toronto',
                            year: 'numeric', month: '2-digit', day: '2-digit',
                            hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
                          }).formatToParts(instant)
                          const value = (key) => fields.find((part) => part.type === key)?.value || ''
                          return `${value('year')}-${value('month')}-${value('day')}T${value('hour')}:${value('minute')}`
                        }
                        let stamp = target.getTime()
                        for (let i = 0; i < 3; i++) {
                          const displayed = getTorontoWallTime(new Date(stamp))
                          const difference = Date.parse(`${local}:00Z`) - Date.parse(`${displayed}:00Z`)
                          if (!Number.isFinite(difference)) return
                          stamp += difference
                        }
                        if (getTorontoWallTime(new Date(stamp)) !== local) {
                          window.alert('This Toronto time does not exist due to daylight saving time. Choose another time.')
                          return
                        }
                        updateDraft('ttcRemoveAt', new Date(stamp).toISOString())
                      }}
                    />
                    <small>Optional. Official TTC resolution may remove the pin earlier.</small>
                  </label>
                )}
              </>
            )}


            {tab === 'new' && cityKey === 'toronto' && (
              <div className="admin-field admin-field-wide" style={{ border: '1px solid rgba(0,0,0,.25)', padding: 12 }}>
                <strong>TOP EATS · JSON TO REVIEW EDITOR</strong>
                <p>Import only stages restaurant drafts in the TOP EATS review list. Select each restaurant, edit it in the existing side editor, and publish individually. Nothing publishes on import.</p>
                <input type="file" accept=".json,application/json" onChange={loadTopEatsJson} disabled={topEatsImportRunning} />
                {topEatsImportMessage && <p role="status">{topEatsImportMessage}</p>}
                {topEatsImport && <div>
                  <p><strong>{topEatsImport.year}</strong> · {topEatsImport.completeSnapshot ? 'Complete selection' : 'Partial update'} · {topEatsPrepared.filter((item) => item.kind === 'NEW').length} new · {topEatsPrepared.filter((item) => item.kind === 'UPDATED').length} changed · {topEatsPrepared.filter((item) => item.kind === 'UNCHANGED').length} unchanged · {topEatsMissing.length} missing (review only)</p>
                  <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                    {topEatsPrepared.filter((item) => item.kind !== 'UNCHANGED').map((item) =>
                      <div key={item.candidate.id} style={{ padding: '4px 0' }}>{item.kind} · {item.candidate.title} · {item.candidate.michelinDistinction}</div>
                    )}
                    {topEatsMissing.map((item) => <div key={item.id}>MISSING, NOT REMOVED · {item.title}</div>)}
                  </div>
                  <div className="admin-form-actions">
                    <button type="button" className="admin-save" onClick={stageTopEatsImport} disabled={topEatsImportRunning}>
                      STAGE IN TOP EATS REVIEW
                    </button>
                    <button type="button" className="admin-cancel" onClick={() => setTopEatsImport(null)} disabled={topEatsImportRunning}>CANCEL</button>
                  </div>
                </div>}
              </div>
            )}

            {tab ===
              'new' && (
              <>
                <label className="admin-field">
                  <span>
                    TYPE
                  </span>

                  <select
                    value={
                      draft.category
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'category',
                          event.target.value
                        )
                    }
                  >

                    <option value="store">
                      STORE
                    </option>

                    <option value="restaurant">
                      RESTAURANT
                    </option>

                    <option value="business">
                      BUSINESS
                    </option>

                    <option value="community-place">
                      COMMUNITY PLACE
                    </option>

                    <option value="library">
                      LIBRARY
                    </option>

                    <option value="community-centre">
                      COMMUNITY CENTRE
                    </option>

                    <option value="gallery">
                      GALLERY
                    </option>

                    <option value="cinema">
                      CINEMA
                    </option>

                    <option value="rink">
                      RINK
                    </option>

                    <option value="pool">
                      POOL
                    </option>

                    <option value="market">
                      MARKET
                    </option>

                    <option value="park">
                      PARK
                    </option>

                    <option value="public-space">
                      PUBLIC SPACE
                    </option>
                  </select>
                </label>

                {(
                  draft.category === 'restaurant' ||
                  draft.category === 'business' ||
                  draft.topEats === true
                ) && (
                  <>
                    <label className="admin-field">
                      <span>TOP EATS</span>
                      <select
                        value={draft.topEats === true ? 'yes' : 'no'}
                        onChange={(event) => updateDraft('topEats', event.target.value === 'yes')}
                      >
                        <option value="no">NO — NEW BUSINESSES</option>
                        <option value="yes">YES — TOP EATS</option>
                      </select>
                    </label>
                    {draft.topEats === true && (
                      <label className="admin-field">
                        <span>MICHELIN DISTINCTION</span>
                        <select
                          value={draft.michelinDistinction || 'selected'}
                          onChange={(event) => updateDraft('michelinDistinction', event.target.value)}
                        >
                          <option value="selected">MICHELIN SELECTED</option>
                          <option value="bib">BIB GOURMAND</option>
                          <option value="1">1 MICHELIN STAR</option>
                          <option value="2">2 MICHELIN STARS</option>
                          <option value="3">3 MICHELIN STARS</option>
                        </select>
                      </label>
                    )}
                  </>
                )}

                <label className="admin-field">
                  <span>
                    CUISINE / FOOD TYPE
                  </span>

                  <input
                    value={
                      draft.cuisine ||
                      ''
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'cuisine',
                          event.target.value
                        )
                    }
                    placeholder="Pizza, Japanese, Indian, cafe..."
                  />
                </label>


                {(
                  draft.category ===
                    'store' ||
                  draft.category ===
                    'restaurant' ||
                  draft.category ===
                    'business'
                ) && (
                  <label className="admin-field">
                    <span>
                      MAP ICON
                    </span>

                    <select
                      value={
                        draft.businessIcon ||
                        ''
                      }
                      onChange={
                        (event) =>
                          updateDraft(
                            'businessIcon',
                            event.target.value
                          )
                      }
                    >
                      <option value="">
                        DEFAULT PIN
                      </option>

                      {NEW_BUSINESS_ICON_OPTIONS.map(
                        (
                          option
                        ) => (
                          <option
                            key={
                              option.value
                            }
                            value={
                              option.value
                            }
                          >
                            {
                              option.label
                            }
                          </option>
                        )
                      )}
                    </select>
                  </label>
                )}


                {getNewServerSubtype(
                  draft
                ) ===
                  'events' && (
                  <label className="admin-field">
                    <span>
                      COMMUNITY MAP ICON
                    </span>

                    <select
                      value={
                        draft.eventPinIcon ||
                        ''
                      }
                      onChange={
                        (event) =>
                          updateDraft(
                            'eventPinIcon',
                            event.target.value
                          )
                      }
                    >
                      <option value="">
                        AUTO FROM PLACE TYPE
                      </option>

                      {NEW_COMMUNITY_PIN_ICON_OPTIONS.map(
                        (
                          option
                        ) => (
                          <option
                            key={
                              option.value
                            }
                            value={
                              option.value
                            }
                          >
                            {
                              option.label
                            }
                          </option>
                        )
                      )}
                    </select>
                  </label>
                )}


                <label className="admin-field">
                  <span>
                    STATUS
                  </span>

                  <select
                    value={
                      draft.status
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'status',
                          event.target.value
                        )
                    }
                  >
                    <option value="proposed">
                      PROPOSED
                    </option>

                    <option value="approved">
                      APPROVED
                    </option>

                    <option value="construction">
                      UNDER CONSTRUCTION
                    </option>

                    <option value="opening-soon">
                      OPENING SOON
                    </option>

                    <option value="open">
                      OPEN
                    </option>

                    <option value="cancelled">
                      CANCELLED
                    </option>
                  </select>
                </label>

                <label className="admin-field">
                  <span>
                    ANNOUNCED
                  </span>

                  <input
                    type="date"
                    value={
                      draft.announcedAt
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'announcedAt',
                          event.target.value
                        )
                    }
                  />
                </label>

                <label className="admin-field">
                  <span>
                    EXPECTED / OPENING
                  </span>

                  <input
                    type="date"
                    value={
                      draft.expectedAt
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'expectedAt',
                          event.target.value
                        )
                    }
                  />
                </label>


                {draft.sourceFirstSeenLabel && (
                  <div className="admin-field">
                    <span>
                      NOWSERVING FIRST SEEN
                    </span>

                    <div
                      style={{
                        border:
                          '1px solid rgba(0,0,0,0.18)',

                        padding:
                          '11px 12px',

                        minHeight:
                          '18px',
                      }}
                    >
                      {String(
                        draft.sourceFirstSeenLabel
                      )
                        .toUpperCase()}
                    </div>
                  </div>
                )}
              </>
            )}


            {tab ===
              'historic' && (
              <>

                <label className="admin-field">
                  <span>
                    EDITORIAL STATUS
                  </span>

                  <select
                    value={
                      draft.editorialStatus ||
                      'researching'
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'editorialStatus',
                          event.target.value
                        )
                    }
                  >
                    <option value="researching">
                      RESEARCHING
                    </option>

                    <option value="writing">
                      WRITING
                    </option>

                    <option value="fact-check">
                      FACT CHECK
                    </option>

                    <option value="ready">
                      READY
                    </option>
                  </select>
                </label>


                <div className="admin-field admin-field-wide">
                  <span>
                    PIN ICON
                  </span>


                  <div
                    style={{
                      border:
                        '1px solid rgba(0,0,0,0.18)',

                      padding:
                        '12px',
                    }}
                  >
                    <div
                      style={{
                        display:
                          'grid',

                        gridTemplateColumns:
                          'minmax(180px, 1fr) minmax(140px, 220px)',

                        gap:
                          '8px',
                      }}
                    >
                      <input
                        type="search"
                        value={
                          historicPinIconSearch
                        }
                        onChange={
                          (
                            event
                          ) =>
                            setHistoricPinIconSearch(
                              event.target.value
                            )
                        }
                        placeholder="Search icons: murder, cemetery, train, hospital..."
                        aria-label="Search Historic pin icons"
                      />


                      <select
                        value={
                          historicPinIconCategory
                        }
                        onChange={
                          (
                            event
                          ) =>
                            setHistoricPinIconCategory(
                              event.target.value
                            )
                        }
                        aria-label="Historic pin icon category"
                      >
                        {HISTORIC_PIN_ICON_CATEGORIES.map(
                          (
                            category
                          ) => (
                            <option
                              key={
                                category
                              }
                              value={
                                category
                              }
                            >
                              {
                                category.toUpperCase()
                              }
                            </option>
                          )
                        )}
                      </select>
                    </div>


                    <div
                      style={{
                        margin:
                          '10px 0',

                        fontSize:
                          '14px',

                        fontWeight:
                          '700',
                      }}
                    >
                      SELECTED · {
                        selectedHistoricPinIcon.emoji
                      } {
                        selectedHistoricPinIcon.label
                          .toUpperCase()
                      }
                    </div>


                    <div
                      style={{
                        display:
                          'grid',

                        gridTemplateColumns:
                          'repeat(auto-fill, minmax(145px, 1fr))',

                        gap:
                          '6px',

                        maxHeight:
                          '270px',

                        overflowY:
                          'auto',
                      }}
                    >
                      {filteredHistoricPinIcons.map(
                        (
                          icon
                        ) => (
                          <button
                            type="button"
                            key={
                              icon.id
                            }
                            className={
                              draft.pinIcon ===
                                icon.id
                                ? 'admin-review-type-filter admin-review-type-filter-active'
                                : 'admin-review-type-filter'
                            }
                            onClick={() =>
                              updateDraft(
                                'pinIcon',
                                icon.id
                              )
                            }
                            title={
                              `${icon.label} · ${icon.category}`
                            }
                          >
                            <span
                              style={{
                                fontSize:
                                  '20px',
                              }}
                            >
                              {
                                icon.emoji
                              }
                            </span>

                            {' '}

                            {
                              icon.label
                            }
                          </button>
                        )
                      )}
                    </div>


                    {filteredHistoricPinIcons.length ===
                      0 && (
                      <div
                        className="admin-empty"
                        style={{
                          marginTop:
                            '10px',
                        }}
                      >
                        NO ICONS FOUND.
                      </div>
                    )}
                  </div>
                </div>


                <div className="admin-field admin-field-wide">
                  <span>
                    TIME TYPE
                  </span>

                  <div className="historic-time-options">
                    <button
                      type="button"
                      className={
                        draft.timeMode ===
                        'event'
                          ? 'historic-time-button historic-time-button-active'
                          : 'historic-time-button'
                      }
                      onClick={() =>
                        changeHistoricTimeMode(
                          'event'
                        )
                      }
                    >
                      EVENT
                    </button>

                    <button
                      type="button"
                      className={
                        draft.timeMode ===
                        'range'
                          ? 'historic-time-button historic-time-button-active'
                          : 'historic-time-button'
                      }
                      onClick={() =>
                        changeHistoricTimeMode(
                          'range'
                        )
                      }
                    >
                      RANGE
                    </button>

                    <button
                      type="button"
                      className={
                        draft.timeMode ===
                        'present'
                          ? 'historic-time-button historic-time-button-active'
                          : 'historic-time-button'
                      }
                      onClick={() =>
                        changeHistoricTimeMode(
                          'present'
                        )
                      }
                    >
                      STILL HERE
                    </button>
                  </div>
                </div>


                {draft.timeMode ===
                  'event' && (
                  <label className="admin-field">
                    <span>
                      YEAR
                    </span>

                    <input
                      type="number"
                      value={
                        draft.year
                      }
                      onChange={
                        (event) =>
                          changeHistoricEventYear(
                            event.target.value
                          )
                      }
                      placeholder="1931"
                    />
                  </label>
                )}


                {draft.timeMode ===
                  'range' && (
                  <>
                    <label className="admin-field">
                      <span>
                        START YEAR
                      </span>

                      <input
                        type="number"
                        value={
                          draft.startYear
                        }
                        onChange={
                          (event) =>
                            changeHistoricStartYear(
                              event.target.value
                            )
                        }
                        placeholder="1931"
                      />
                    </label>

                    <label className="admin-field">
                      <span>
                        END YEAR
                      </span>

                      <input
                        type="number"
                        value={
                          draft.endYear
                        }
                        onChange={
                          (event) =>
                            updateDraft(
                              'endYear',
                              event.target.value
                            )
                        }
                        placeholder="1989"
                      />
                    </label>
                  </>
                )}


                {draft.timeMode ===
                  'present' && (
                  <label className="admin-field">
                    <span>
                      START YEAR
                    </span>

                    <input
                      type="number"
                      value={
                        draft.startYear
                      }
                      onChange={
                        (event) =>
                          changeHistoricStartYear(
                            event.target.value
                          )
                      }
                      placeholder="1931"
                    />
                  </label>
                )}


                <label className="admin-field">
                  <span>
                    TYPE
                  </span>

                  <select
                    value={
                      draft.category
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'category',
                          event.target.value
                        )
                    }
                  >
                    <option value="place">
                      PLACE
                    </option>

                    <option value="event">
                      EVENT
                    </option>

                    <option value="building">
                      BUILDING
                    </option>

                    <option value="business">
                      BUSINESS
                    </option>

                    <option value="infrastructure">
                      INFRASTRUCTURE
                    </option>

                    <option value="person">
                      PERSON
                    </option>

                    <option value="neighbourhood">
                      NEIGHBOURHOOD
                    </option>

                    <option value="other">
                      OTHER
                    </option>
                  </select>
                </label>


                <div className="admin-field admin-field-wide">
                  <span>
                    APPEARS IN
                  </span>

                  <div
                    style={{
                      border:
                        '1px solid rgba(0,0,0,0.18)',

                      padding:
                        '12px',

                      display:
                        'grid',

                      gap:
                        '10px',

                      maxHeight:
                        '360px',

                      overflowY:
                        'auto',
                    }}
                  >
                    <div className="admin-record-meta">
                      CHECK A LAYER TO SHOW THIS PIN THERE. UNCHECK IT TO REMOVE THE PIN FROM ONLY THAT LAYER.
                    </div>

                    <div className="admin-record-meta">
                      THIS IS ONE CANONICAL PIN. UNCHECKING A LAYER DOES NOT DELETE THE PIN. DELETE PIN EVERYWHERE IS THE ONLY FULL DELETE.
                    </div>

                    {cityHistoricCategories.map(
                      (category) => {
                        const membershipLayers =
                          cityHistoricLayers.filter(
                            (layer) =>
                              layer.categoryId ===
                                category.id
                          )


                        if (
                          membershipLayers.length ===
                            0
                        ) {
                          return null
                        }


                        return (
                          <div
                            key={
                              category.id
                            }
                            style={{
                              display:
                                'grid',

                              gap:
                                '6px',
                            }}
                          >
                            <strong
                              style={{
                                fontSize:
                                  '10px',

                                letterSpacing:
                                  '0.06em',
                              }}
                            >
                              {
                                getHistoricPinIcon(
                                  category.pinIcon ||
                                  'map-pin'
                                ).emoji
                              } {category.title}
                            </strong>

                            <div
                              style={{
                                display:
                                  'grid',

                                gridTemplateColumns:
                                  'repeat(auto-fit, minmax(210px, 1fr))',

                                gap:
                                  '6px',
                              }}
                            >
                              {membershipLayers.map(
                                (layer) => (
                                  <label
                                    key={
                                      layer.id
                                    }
                                    style={{
                                      display:
                                        'flex',

                                      gap:
                                        '8px',

                                      alignItems:
                                        'center',

                                      border:
                                        '1px solid rgba(0,0,0,0.12)',

                                      padding:
                                        '8px',
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={
                                        draftHistoricMembershipLayerIds.includes(
                                          layer.id
                                        )
                                      }
                                      onChange={() =>
                                        toggleHistoricLayerMembership(
                                          layer.id
                                        )
                                      }
                                    />

                                    <span>
                                      {
                                        getHistoricPinIcon(
                                          layer.pinIcon ||
                                          category.pinIcon ||
                                          'map-pin'
                                        ).emoji
                                      } {layer.title}
                                      {draft.historicLayerId ===
                                        layer.id
                                        ? ' · PRIMARY'
                                        : ''}
                                    </span>
                                  </label>
                                )
                              )}
                            </div>
                          </div>
                        )
                      }
                    )}
                  </div>
                </div>


                <div className="admin-field admin-field-wide">
                  <span>
                    HISTORICAL LAYER
                  </span>

                  <div className="historic-placement">
                    <div className="historic-placement-modes">
                      <button
                        type="button"
                        className={
                          draft.layerPlacementMode ===
                          'auto'
                            ? 'historic-placement-mode historic-placement-mode-active'
                            : 'historic-placement-mode'
                        }
                        onClick={() =>
                          changeHistoricPlacementMode(
                            'auto'
                          )
                        }
                      >
                        AUTO
                      </button>

                      <button
                        type="button"
                        className={
                          draft.layerPlacementMode ===
                          'manual'
                            ? 'historic-placement-mode historic-placement-mode-active'
                            : 'historic-placement-mode'
                        }
                        onClick={() =>
                          changeHistoricPlacementMode(
                            'manual'
                          )
                        }
                      >
                        MANUAL
                      </button>
                    </div>


                    {draft.layerPlacementMode ===
                      'auto' && (
                      <div className="historic-placement-preview">
                        <strong>
                          {
                            historicPlacement?.title
                          }
                        </strong>

                        <span>
                          {
                            historicPlacement?.detail
                          }
                        </span>
                      </div>
                    )}


                    {draft.layerPlacementMode ===
                      'manual' && (
                      <>
                        <select
                          className="historic-layer-select"
                          value={
                            draft.layerOverrideType &&
                            draft.layerOverrideYear
                              ? (
                                  `${draft.layerOverrideType}:` +
                                  `${draft.layerOverrideYear}`
                                )
                              : ''
                          }
                          onChange={
                            (event) =>
                              changeHistoricManualLayer(
                                event.target.value
                              )
                          }
                        >
                          <option value="">
                            CHOOSE HISTORICAL VIEW
                          </option>

                          {historicalLayers.map(
                            (layer) => (
                              <option
                                key={
                                  (
                                    `${layer.layerType}-` +
                                    `${layer.year}`
                                  )
                                }
                                value={
                                  (
                                    `${layer.layerType}:` +
                                    `${layer.year}`
                                  )
                                }
                              >
                                {
                                  layer.label
                                }
                              </option>
                            )
                          )}
                        </select>

                        <div className="historic-placement-preview">
                          <strong>
                            {
                              historicPlacement?.title
                            }
                          </strong>

                          <span>
                            {
                              historicPlacement?.detail
                            }
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>


                {historicPreviewLayer && (
                  <div className="admin-field admin-field-wide">
                    <span>
                      HISTORICAL PREVIEW
                    </span>

                    <div className="historic-admin-preview">
                      <div className="historic-admin-preview-heading">
                        <strong>
                          {
                            historicPreviewLayer.label
                          }
                        </strong>

                        <span>
                          DRAG THE PIN OR CLICK THE HISTORICAL VIEW TO FINE-TUNE ITS LOCATION.
                        </span>
                      </div>

                      <HistoricPreviewMap
                        city={
                          city
                        }
                        layer={
                          historicPreviewLayer
                        }
                        longitude={
                          draft.longitude
                        }
                        latitude={
                          draft.latitude
                        }
                        onChange={
                          changeCustomPinPosition
                        }
                      />
                    </div>
                  </div>
                )}
              </>
            )}


            <label className="admin-field">
              <span>
                SOURCE
              </span>

              <input
                value={
                  draft.source
                }
                onChange={
                  (event) =>
                    updateDraft(
                      'source',
                      event.target.value
                    )
                }
                placeholder="Source name"
              />
            </label>


            <label className="admin-field">
              <span>
                SOURCE URL
              </span>

              <input
                type="url"
                value={
                  draft.sourceUrl
                }
                onChange={
                  (event) =>
                    updateDraft(
                      'sourceUrl',
                      event.target.value
                    )
                }
                placeholder="https://..."
              />
            </label>


            {tab ===
              'new' && (
              <label className="admin-field admin-field-wide">
                <span>
                  BUSINESS LINK
                </span>

                <input
                  type="url"
                  value={
                    draft.businessUrl ||
                    ''
                  }
                  onChange={
                    (event) =>
                      updateDraft(
                        'businessUrl',
                        event.target.value
                      )
                  }
                  placeholder="Official website or Instagram"
                />
              </label>
            )}


            {tab ===
              'historic' && (
              <>
                <div className="admin-field admin-field-wide">
                  <span>
                    IMAGE URL
                  </span>

                  <input
                    type="url"
                    value={
                      draft.imageUrl ||
                      ''
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'imageUrl',
                          event.target.value
                        )
                    }
                    placeholder="Paste direct image URL"
                  />

                  {draft.imageUrl && (
                    <img
                      key={
                        draft.imageUrl
                      }
                      src={
                        normalizeSourceUrl(
                          draft.imageUrl
                        )
                      }
                      alt="Historic preview"
                      loading="lazy"
                      onError={
                        (event) => {
                          event.currentTarget.style.display =
                            'none'
                        }
                      }
                      style={{
                        display:
                          'block',

                        width:
                          '100%',

                        maxWidth:
                          '520px',

                        maxHeight:
                          '340px',

                        objectFit:
                          'contain',

                        marginTop:
                          '12px',

                        borderRadius:
                          '4px',
                      }}
                    />
                  )}
                </div>


                <div className="admin-field admin-field-wide">
                  <span>
                    VIDEO URL
                  </span>

                  <input
                    type="url"
                    value={
                      draft.videoUrl ||
                      ''
                    }
                    onChange={
                      (event) =>
                        updateDraft(
                          'videoUrl',
                          event.target.value
                        )
                    }
                    placeholder="Paste YouTube, Vimeo, MP4, WebM or OGG URL"
                  />

                  {draft.videoUrl &&
                    getVideoEmbedUrl(
                      draft.videoUrl
                    ) && (
                    <iframe
                      key={
                        draft.videoUrl
                      }
                      src={
                        getVideoEmbedUrl(
                          draft.videoUrl
                        )
                      }
                      title="Historic video preview"
                      loading="lazy"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                      style={{
                        display:
                          'block',

                        width:
                          '100%',

                        maxWidth:
                          '520px',

                        aspectRatio:
                          '16 / 9',

                        marginTop:
                          '12px',

                        border:
                          '0',

                        borderRadius:
                          '4px',
                      }}
                    />
                  )}

                  {draft.videoUrl &&
                    !getVideoEmbedUrl(
                      draft.videoUrl
                    ) &&
                    isDirectVideoUrl(
                      draft.videoUrl
                    ) && (
                    <video
                      key={
                        draft.videoUrl
                      }
                      src={
                        normalizeSourceUrl(
                          draft.videoUrl
                        )
                      }
                      controls
                      preload="metadata"
                      style={{
                        display:
                          'block',

                        width:
                          '100%',

                        maxWidth:
                          '520px',

                        maxHeight:
                          '340px',

                        marginTop:
                          '12px',

                        borderRadius:
                          '4px',
                      }}
                    />
                  )}

                  {draft.videoUrl &&
                    !getVideoEmbedUrl(
                      draft.videoUrl
                    ) &&
                    !isDirectVideoUrl(
                      draft.videoUrl
                    ) && (
                    <a
                      href={
                        normalizeSourceUrl(
                          draft.videoUrl
                        )
                      }
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display:
                          'inline-block',

                        marginTop:
                          '10px',

                        fontSize:
                          '12px',

                        fontWeight:
                          700,

                        letterSpacing:
                          '0.06em',

                        textDecoration:
                          'underline',
                      }}
                    >
                      OPEN VIDEO ↗
                    </a>
                  )}
                </div>
              </>
            )}


            {tab ===
              'news' && (
              <div className="admin-field admin-field-wide">
                <span>
                  IMAGE URL
                </span>

                <input
                  type="url"
                  value={
                    draft.imageUrl ||
                    ''
                  }
                  onChange={
                    (event) =>
                      updateDraft(
                        'imageUrl',
                        event.target.value
                      )
                  }
                  placeholder="Paste direct TPS image URL"
                />

                {draft.sourceUrl && (
                  <a
                    href={
                      normalizeSourceUrl(
                        draft.sourceUrl
                      )
                    }
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display:
                        'inline-block',

                      marginTop:
                        '10px',

                      fontSize:
                        '12px',

                      fontWeight:
                        700,

                      letterSpacing:
                        '0.06em',

                      textDecoration:
                        'underline',
                    }}
                  >
                    OPEN TPS SOURCE ↗
                  </a>
                )}

                {draft.imageUrl && (
                  <img
                    key={
                      draft.imageUrl
                    }
                    src={
                      normalizeSourceUrl(
                        draft.imageUrl
                      )
                    }
                    alt="News preview"
                    onError={
                      (event) => {
                        event.currentTarget.style.display =
                          'none'
                      }
                    }
                    style={{
                      display:
                        'block',

                      width:
                        '100%',

                      maxWidth:
                        '520px',

                      maxHeight:
                        '340px',

                      objectFit:
                        'contain',

                      marginTop:
                        '12px',

                      borderRadius:
                        '4px',
                    }}
                  />
                )}
              </div>
            )}


            <div className="admin-form-actions">
              <button
                type="submit"
                className="admin-save"
              >
                {
                  formSubmitLabel()
                }
              </button>

              {(editingId ||
                editingReviewId) && (
                <button
                  type="button"
                  className="admin-cancel"
                  onClick={
                    resetDraft
                  }
                >
                  CANCEL
                </button>
              )}
            </div>
          </form>
        </section>


        {/* ====================================================
            RECORDS
            ==================================================== */}

        <section className="admin-records">
          <div className="admin-review-type-filters">
            {(tab ===
              'news' ||
              tab ===
                'new') && (
              <button
                type="button"
                className={
                  recordsPanel ===
                  'review'
                    ? 'admin-review-type-filter admin-review-type-filter-active'
                    : 'admin-review-type-filter'
                }
                onClick={() =>
                  setRecordsPanel(
                    'review'
                  )
                }
              >
                {tab ===
                  'news'
                  ? 'NEWSROOM'
                  : 'REVIEW'}
                <span>
                  {
                    reviewItems.length
                  }
                </span>
              </button>
            )}

            <button
              type="button"
              className={
                recordsPanel ===
                'published'
                  ? 'admin-review-type-filter admin-review-type-filter-active'
                  : 'admin-review-type-filter'
              }
              onClick={() =>
                setRecordsPanel(
                  'published'
                )
              }
            >
              {tab ===
                'historic'
                ? 'ARCHIVE'
                : 'PUBLISHED'}
              <span>
                {
                  tab ===
                    'historic'
                    ? historicItems.length
                    : records.length
                }
              </span>
            </button>
          </div>


          {recordsPanel ===
            'review' &&
            (tab ===
              'news' ||
              tab ===
                'new') && (
            <div className="admin-review-section">
              <div className="admin-section-heading">
                {tab ===
                  'news'
                  ? 'NEWSROOM'
                  : 'REVIEW'} · {
                  filteredReviewItems.length
                }

                {filteredReviewItems.length !==
                  reviewItems.length && (
                  <>
                    {' / '}
                    {
                      reviewItems.length
                    }
                  </>
                )}
              </div>


              {tab ===
                'new' &&
                cityKey ===
                  'toronto' &&
                scraperAvailable && (
                <div
                  style={{
                    border:
                      '1px solid rgba(0,0,0,0.18)',

                    padding:
                      '12px',

                    marginBottom:
                      '12px',
                  }}
                >
                  <div
                    style={{
                      display:
                        'flex',

                      alignItems:
                        'center',

                      justifyContent:
                        'space-between',

                      gap:
                        '12px',

                      flexWrap:
                        'wrap',
                    }}
                  >
                    <div>
                      <div
                        className="admin-record-meta"
                        style={{
                          fontWeight:
                            700,
                        }}
                      >
                        NOWSERVINGTO RESTAURANT LEADS
                      </div>

                      <div className="admin-record-meta">
                        DISCOVERY ONLY · EDIT + CONFIRM BEFORE PUBLISHING
                      </div>
                    </div>

                    <button
                      type="button"
                      className="admin-save"
                      disabled={
                        scraperRunning
                      }
                      onClick={
                        updateCurrentCity
                      }
                    >
                      {scraperRunning
                        ? 'SYNCING…'
                        : 'SYNC NOWSERVING'}
                    </button>
                  </div>


                  {scraperError && (
                    <div
                      className="admin-record-meta"
                      style={{
                        marginTop:
                          '10px',
                      }}
                    >
                      ERROR · {scraperError}
                    </div>
                  )}


                  {scraperResult?.nowServingDiagnostics && (
                    <div className="admin-record-meta" style={{ marginTop: '10px' }}>
                      SOURCE EDITION · {scraperResult.nowServingDiagnostics.latestEdition} · PAGES OK · {scraperResult.nowServingDiagnostics.pages.length}/7
                      {Date.now() - Date.parse(scraperResult.nowServingDiagnostics.latestEdition + 'T12:00:00Z') > 3 * 86400000 && (
                        <div style={{ color: '#b45309' }}>SOURCE IS STALE · Older leads are backfilled; new openings require a fresh upstream edition.</div>
                      )}
                      {scraperResult.nowServingDiagnostics.errors.map(message => <div key={message}>PAGE FAILED · {message}</div>)}
                      <div>ALREADY PROCESSED · {scraperResult.processed || 0} · DUPLICATES · {scraperResult.duplicate || 0} · TOO OLD · {scraperResult.tooOld || 0}</div>
                    </div>
                  )}

                  {scraperResult && (
                    <div
                      className="admin-record-meta"
                      style={{
                        marginTop:
                          '10px',
                      }}
                    >
                      FOUND · {
                        Number(
                          scraperResult.found ||
                          scraperResult.eligible ||
                          0
                        )
                      } · ADDED · {
                        Number(
                          scraperResult.added ||
                          0
                        )
                      } · SKIPPED · {
                        Number(
                          scraperResult.skipped ||
                          0
                        )
                      }
                    </div>
                  )}
                </div>
              )}


              {tab ===
                'news' &&
                cityKey ===
                  'toronto' && (
                <div
                  style={{
                    border:
                      '1px solid rgba(0,0,0,0.18)',

                    padding:
                      '12px',

                    marginBottom:
                      '12px',
                  }}
                >
                  <div
                    style={{
                      display:
                        'flex',

                      alignItems:
                        'center',

                      justifyContent:
                        'space-between',

                      gap:
                        '12px',

                      flexWrap:
                        'wrap',
                    }}
                  >
                    <div>
                      <div
                        className="admin-record-meta"
                        style={{
                          fontWeight:
                            700,
                        }}
                      >
                        OFFICIAL LIVE SOURCES
                      </div>

                      <div className="admin-record-meta">
                        🚔 POLICE · 🚒 FIRE · 🚌 TRANSIT
                      </div>
                    </div>

                    <button
                      type="button"
                      className="admin-save"
                      disabled={
                        tpsInboxRunning ||
                        scraperRunning
                      }
                      onClick={
                        syncOfficialTorontoNews
                      }
                    >
                      {(tpsInboxRunning ||
                        scraperRunning)
                        ? 'SYNCING…'
                        : 'SYNC OFFICIAL SOURCES'}
                    </button>
                  </div>


                  {(tpsInboxError ||
                    scraperError) && (
                    <div
                      className="admin-record-meta"
                      style={{
                        marginTop:
                          '10px',
                      }}
                    >
                      {tpsInboxError
                        ? `POLICE ERROR · ${tpsInboxError}`
                        : ''}

                      {tpsInboxError &&
                        scraperError
                        ? ' · '
                        : ''}

                      {scraperError
                        ? `FIRE / TRANSIT ERROR · ${scraperError}`
                        : ''}
                    </div>
                  )}
                </div>
              )}


              {/* NEWSROOM SOURCE */}

              {tab ===
                'news' && (
                <div className="admin-review-type-filters">
                  {[
                    [
                      'all',
                      'ALL',
                      '',
                    ],

                    [
                      'police',
                      'POLICE',
                      '🚔',
                    ],

                    [
                      'fire',
                      'FIRE',
                      '🚒',
                    ],

                    [
                      'transit',
                      'TRANSIT',
                      '🚌',
                    ],
                  ].map(
                    ([
                      value,
                      label,
                      icon,
                    ]) => (
                      <button
                        type="button"
                        className={
                          newsroomSourceFilter ===
                          value
                            ? 'admin-review-type-filter admin-review-type-filter-active'
                            : 'admin-review-type-filter'
                        }
                        key={
                          value
                        }
                        onClick={() =>
                          setNewsroomSourceFilter(
                            value
                          )
                        }
                      >
                        {icon
                          ? `${icon} ${label}`
                          : label}

                        <span>
                          {
                            newsroomSourceCounts[
                              value
                            ] ||
                            0
                          }
                        </span>
                      </button>
                    )
                  )}
                </div>
              )}


              {/* NEWSROOM ACTION */}

              {tab ===
                'news' && (
                <div className="admin-review-type-filters">
                  {[
                    [
                      'all',
                      'ALL ACTIVITY',
                    ],

                    [
                      'new',
                      'NEW',
                    ],

                    [
                      'update',
                      'UPDATES',
                    ],

                    [
                      'resolve',
                      'RESOLVE',
                    ],
                  ].map(
                    ([
                      value,
                      label,
                    ]) => (
                      <button
                        type="button"
                        className={
                          newsroomActionFilter ===
                          value
                            ? 'admin-review-type-filter admin-review-type-filter-active'
                            : 'admin-review-type-filter'
                        }
                        key={
                          value
                        }
                        onClick={() =>
                          setNewsroomActionFilter(
                            value
                          )
                        }
                      >
                        {label}

                        <span>
                          {
                            newsroomActionCounts[
                              value
                            ] ||
                            0
                          }
                        </span>
                      </button>
                    )
                  )}
                </div>
              )}


              {/* NEW TYPE */}

              {tab ===
                'new' && (
                <div className="admin-review-type-filters">
                  {[
                    [
                      'all',
                      'ALL',
                    ],

                    [
                      'business',
                      'BUSINESSES',
                    ],

                    [
                      'top-eats',
                      'TOP EATS',
                    ],

                    [
                      'community',
                      'COMMUNITY',
                    ],
                  ].map(
                    ([
                      value,
                      label,
                    ]) => (
                      <button
                        type="button"
                        className={
                          newTypeFilter ===
                          value
                            ? 'admin-review-type-filter admin-review-type-filter-active'
                            : 'admin-review-type-filter'
                        }
                        key={
                          value
                        }
                        onClick={() =>
                          setNewTypeFilter(
                            value
                          )
                        }
                      >
                        {label}

                        <span>
                          {
                            newTypeCounts[
                              value
                            ] ||
                            0
                          }
                        </span>
                      </button>
                    )
                  )}
                </div>
              )}


              {/* NEW STATUS */}



              {/* DATE */}

              <div className="admin-review-date-filters">
                <button
                  type="button"
                  className={
                    reviewRange ===
                    '7'
                      ? 'admin-review-date-filter admin-review-date-filter-active'
                      : 'admin-review-date-filter'
                  }
                  onClick={() =>
                    setReviewRange(
                      '7'
                    )
                  }
                >
                  7 DAYS
                </button>


                <button
                  type="button"
                  className={
                    reviewRange ===
                    '30'
                      ? 'admin-review-date-filter admin-review-date-filter-active'
                      : 'admin-review-date-filter'
                  }
                  onClick={() =>
                    setReviewRange(
                      '30'
                    )
                  }
                >
                  30 DAYS
                </button>


                <button
                  type="button"
                  className={
                    reviewRange ===
                    '90'
                      ? 'admin-review-date-filter admin-review-date-filter-active'
                      : 'admin-review-date-filter'
                  }
                  onClick={() =>
                    setReviewRange(
                      '90'
                    )
                  }
                >
                  90 DAYS
                </button>


                <button
                  type="button"
                  className={
                    reviewRange ===
                    'all'
                      ? 'admin-review-date-filter admin-review-date-filter-active'
                      : 'admin-review-date-filter'
                  }
                  onClick={() =>
                    setReviewRange(
                      'all'
                    )
                  }
                >
                  ALL
                </button>
              </div>


              {filteredReviewItems.length ===
                0 && (
                <div className="admin-empty">
                  {tab ===
                    'news'
                    ? 'NOTHING IN THE NEWSROOM.'
                    : 'NOTHING IN THIS VIEW.'}
                </div>
              )}


              {groupedReviewItems.map(
                (group) => (
                  <div
                    className="admin-review-date-group"
                    key={
                      group.key
                    }
                  >
                    <div className="admin-review-date-heading">
                      <span>
                        {
                          group.label
                        }
                      </span>

                      <span>
                        {
                          group.records.length
                        }
                      </span>
                    </div>


                    {group.records.map(
                      (
                        record
                      ) => {
                        const newsroomAction =
                          tab ===
                            'news'
                            ? getNewsroomAction(
                                record
                              )
                            : 'new'


                        const nowServingLead =
                          tab ===
                            'new' &&
                          isNowServingLead(
                            record
                          )


                        const previousRecord =
                          record.previousRecord ||
                          null


                        const incomingRecord =
                          record.incomingRecord ||
                          record


                        const displayRecord =
                          getNewsroomDisplayRecord(
                            record
                          )

                        // TPS-only: keep the official image and source accessible
                        // on both replacement reviews and removal acknowledgements.
                        const policePreviewImageUrl =
                          isTpsNewsroomRecord(record)
                            ? normalizeSourceUrl(
                                displayRecord?.imageUrl ||
                                incomingRecord?.imageUrl ||
                                record.imageUrl ||
                                previousRecord?.imageUrl ||
                                ''
                              )
                            : ''

                        const policeSourceLink =
                          isTpsNewsroomRecord(record)
                            ? normalizeSourceUrl(
                                displayRecord?.sourceUrl ||
                                incomingRecord?.sourceUrl ||
                                record.sourceUrl ||
                                previousRecord?.sourceUrl ||
                                ''
                              )
                            : ''


                        const changedFields =
                          Array.isArray(
                            record.changedFields
                          ) &&
                          record.changedFields.length >
                            0
                            ? record.changedFields
                            : getNewsroomChangedFields(
                                previousRecord,
                                incomingRecord
                              )


                        return (
                          <article
                            className="admin-review-record"
                            key={
                              record.id
                            }
                          >
                            <div className="admin-record-top">
                              <span className="admin-record-type">
                                {tab ===
                                  'news'
                                  ? (
                                      `${getNewsroomSourceIcon(
                                        record
                                      )} ` +
                                      `${getNewsroomSourceLabel(
                                        record
                                      )} · ` +
                                      `${getNewsroomActionLabel(
                                        record
                                      )}`
                                    )
                                  : (
                                      record.category ||
                                      tabLabel(
                                        tab
                                      )
                                    )}
                              </span>

                              <div className="admin-record-meta">
                                {tab ===
                                  'news'
                                  ? (
                                      getNewsroomSourceKey(
                                        record
                                      ) ===
                                        'transit'
                                        ? formatTorontoNewsTimestamp(
                                            record.ttcSourceTime ||
                                            record.publishedAt ||
                                            record.firstSeenAt ||
                                            record.receivedAt
                                          )
                                        : (
                                            record.category &&
                                            record.category !==
                                              'ttc' &&
                                            record.category !==
                                              'fire'
                                              ? String(
                                                  record.category
                                                )
                                                  .replace(
                                                    /-/g,
                                                    ' '
                                                  )
                                                  .toUpperCase()
                                              : ''
                                          )
                                    )
                                  : getReviewSourceLabel(
                                      record
                                    )}

                                {tab ===
                                  'new' &&
                                  record.status && (
                                  <>
                                    {' · '}
                                    {
                                      String(
                                        record.status
                                      )
                                        .toUpperCase()
                                    }
                                  </>
                                )}
                              </div>
                            </div>


                            {tab ===
                              'news' &&
                              newsroomAction ===
                                'update' && (
                              <>
                                <div
                                  className="admin-record-meta"
                                  style={{
                                    marginTop:
                                      '10px',

                                    fontWeight:
                                      700,
                                  }}
                                >
                                  CHANGED · {
                                    changedFields.length >
                                      0
                                      ? changedFields
                                          .map(
                                            formatNewsroomFieldLabel
                                          )
                                          .join(
                                            ' · '
                                          )
                                      : 'OFFICIAL SOURCE UPDATE'
                                  }
                                </div>

                                <div
                                  style={{
                                    display:
                                      'grid',

                                    gap:
                                      '12px',

                                    margin:
                                      '12px 0',
                                  }}
                                >
                                  <div
                                    style={{
                                      border:
                                        '1px solid currentColor',

                                      padding:
                                        '12px',
                                    }}
                                  >
                                    <div className="admin-record-meta">
                                      CURRENT PIN
                                    </div>

                                    <h2>
                                      {
                                        previousRecord?.title ||
                                        record.title
                                      }
                                    </h2>

                                    {(previousRecord?.intersection ||
                                      previousRecord?.location) && (
                                      <div className="admin-record-location">
                                        {
                                          previousRecord.intersection ||
                                          previousRecord.location
                                        }
                                      </div>
                                    )}

                                    {previousRecord?.description && (
                                      <p>
                                        {
                                          getAdminDisplayDescription(
                                            previousRecord
                                          )
                                        }
                                      </p>
                                    )}
                                  </div>

                                  <div
                                    style={{
                                      border:
                                        '2px solid currentColor',

                                      padding:
                                        '12px',
                                    }}
                                  >
                                    <div className="admin-record-meta">
                                      NEW INFORMATION
                                    </div>

                                    <h2>
                                      {
                                        incomingRecord.title ||
                                        record.title
                                      }
                                    </h2>

                                    {(incomingRecord.intersection ||
                                      incomingRecord.location) && (
                                      <div className="admin-record-location">
                                        {
                                          incomingRecord.intersection ||
                                          incomingRecord.location
                                        }
                                      </div>
                                    )}

                                    {incomingRecord.description && (
                                      <p>
                                        {
                                          getAdminDisplayDescription(
                                            incomingRecord
                                          )
                                        }
                                      </p>
                                    )}

                                    {incomingRecord.ttcEffect && (
                                      <div className="admin-record-meta">
                                        TTC STATUS · {
                                          String(
                                            incomingRecord.ttcEffect
                                          )
                                            .replace(
                                              /_/g,
                                              ' '
                                            )
                                        }
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </>
                            )}


                            {tab ===
                              'news' &&
                              newsroomAction ===
                                'resolve' && (
                              <>
                                <div
                                  style={{
                                    border:
                                      '2px solid currentColor',

                                    padding:
                                      '12px',

                                    margin:
                                      '12px 0',
                                  }}
                                >
                                  <div className="admin-record-meta">
                                    {
                                      record.resolutionReason ===
                                        'police-wanted-suspect-arrested'
                                        ? 'PUBLIC WANTED / SUSPECT PIN ALREADY CLOSED'
                                        : 'PUBLIC MISSING PIN ALREADY CLOSED'
                                    }
                                  </div>

                                  <h2>
                                    {
                                      displayRecord.title ||
                                      record.title
                                    }
                                  </h2>

                                  {(displayRecord.intersection ||
                                    displayRecord.location) && (
                                    <div className="admin-record-location">
                                      {
                                        displayRecord.intersection ||
                                        displayRecord.location
                                      }
                                    </div>
                                  )}

                                  {displayRecord.description && (
                                    <p>
                                      {
                                        getAdminDisplayDescription(
                                          displayRecord
                                        )
                                      }
                                    </p>
                                  )}
                                </div>

                                <div className="admin-record-meta">
                                  {isTpsNewsroomRecord(
                                    record
                                  )
                                    ? (
                                        record.resolutionReason ===
                                          'police-wanted-suspect-arrested'
                                          ? 'OFFICIAL TPS ARREST UPDATE · CLOSE ACKNOWLEDGEMENT ONLY'
                                          : 'OFFICIAL TPS LOCATED NOTICE · ACKNOWLEDGE ONLY'
                                      )
                                    : (
                                        record.resolutionReason ===
                                          'missing-from-live-feed'
                                          ? (
                                              `NO LONGER PRESENT IN OFFICIAL LIVE FEED` +
                                              (
                                                record.missingPolls
                                                  ? ` · ${record.missingPolls} CONSECUTIVE CHECKS`
                                                  : ''
                                              )
                                            )
                                          : 'OFFICIAL SOURCE REQUESTS RESOLUTION'
                                      )}
                                </div>


                                {isTpsNewsroomRecord(
                                  record
                                ) &&
                                  String(
                                    record?.category ||
                                    ''
                                  )
                                    .toLowerCase() ===
                                    'located' && (
                                  <div
                                    style={{
                                      border:
                                        '1px solid currentColor',

                                      padding:
                                        '12px',

                                      margin:
                                        '12px 0',
                                    }}
                                  >
                                    <div className="admin-record-meta">
                                      LOCATED RELEASE · MANUAL STORY LEAD
                                    </div>

                                    <h2>
                                      {
                                        incomingRecord.tpsReleaseTitle ||
                                        record.tpsReleaseTitle ||
                                        incomingRecord.title ||
                                        record.title
                                      }
                                    </h2>

                                    {incomingRecord.description && (
                                      <p>
                                        {
                                          getAdminDisplayDescription(
                                            incomingRecord
                                          )
                                        }
                                      </p>
                                    )}

                                    {(incomingRecord.sourceUrl ||
                                      record.sourceUrl) && (
                                      <div className="admin-record-meta">
                                        SOURCE · {
                                          <a
                                            href={
                                              incomingRecord.sourceUrl ||
                                              record.sourceUrl
                                            }
                                            target="_blank"
                                            rel="noreferrer"
                                          >
                                            Toronto Police Service
                                          </a>
                                        }
                                      </div>
                                    )}
                                  </div>
                                )}
                              </>
                            )}


                            {(
                              tab !==
                                'news' ||
                              newsroomAction ===
                                'new'
                            ) && (
                              <>
                                <h2>
                                  {
                                    record.title
                                  }
                                </h2>

                                {(record.intersection ||
                                  record.location) && (
                                  <div className="admin-record-location">
                                    {
                                      record.intersection ||
                                      record.location
                                    }
                                  </div>
                                )}

                                {record.description && (
                                  <p>
                                    {
                                      getAdminDisplayDescription(
                                        record
                                      )
                                    }
                                  </p>
                                )}

                                {tab ===
                                  'new' &&
                                  isFarmersMarketRecord(
                                    record
                                  ) && (
                                  <div
                                    style={{
                                      border:
                                        '1px solid currentColor',

                                      padding:
                                        '10px',

                                      margin:
                                        '10px 0',
                                    }}
                                  >
                                    <div className="admin-record-meta">
                                      FARMERS MARKET SCHEDULE · {
                                        getFarmersMarketMissingScheduleFields(
                                          record
                                        ).length >
                                          0
                                          ? 'DATES NEEDED'
                                          : String(
                                              record.seasonType ||
                                              'READY'
                                            )
                                              .replace(
                                                /-/g,
                                                ' '
                                              )
                                              .toUpperCase()
                                      }
                                    </div>

                                    {String(
                                      record.seasonType ||
                                      ''
                                    )
                                      .toLowerCase() !==
                                        'year-round' && (
                                      <div className="admin-record-meta">
                                        SEASON · {
                                          record.seasonStart
                                            ? formatFarmersMarketDate(
                                                record.seasonStart
                                              )
                                            : 'OPENING DATE NEEDED'
                                        }{' → '}{
                                          record.seasonEnd
                                            ? formatFarmersMarketDate(
                                                record.seasonEnd
                                              )
                                            : 'CLOSING DATE NEEDED'
                                        }
                                      </div>
                                    )}

                                    <div className="admin-record-meta">
                                      DAYS · {
                                        Array.isArray(
                                          record.weekdays
                                        ) &&
                                        record.weekdays.length >
                                          0
                                          ? record.weekdays
                                              .join(
                                                ' · '
                                              )
                                              .toUpperCase()
                                          : 'NEEDED'
                                      }
                                    </div>

                                    <div className="admin-record-meta">
                                      HOURS · {
                                        String(
                                          record.hoursText ||
                                          ''
                                        )
                                          .trim() ||
                                        (
                                          record.openTime &&
                                          record.closeTime
                                            ? `${record.openTime}–${record.closeTime}`
                                            : 'NEEDED'
                                        )
                                      }
                                    </div>

                                    {getFarmersMarketMissingScheduleFields(
                                      record
                                    ).length >
                                      0 && (
                                      <div
                                        className="admin-record-meta"
                                        style={{
                                          marginTop:
                                            '5px',

                                          fontWeight:
                                            700,
                                        }}
                                      >
                                        MISSING · {
                                          getFarmersMarketMissingScheduleFields(
                                            record
                                          )
                                            .map(
                                              formatFarmersMarketMissingField
                                            )
                                            .join(
                                              ' · '
                                            )
                                        }
                                      </div>
                                    )}
                                  </div>
                                )}
                              </>
                            )}


                            {record.sourceFirstSeenLabel && (
                              <div className="admin-record-meta">
                                NOWSERVING FIRST SEEN · {
                                  String(
                                    record.sourceFirstSeenLabel
                                  )
                                    .toUpperCase()
                                }
                              </div>
                            )}


                            {record.announcedAt && (
                              <div className="admin-record-meta">
                                ANNOUNCED · {
                                  record.announcedAt
                                }
                              </div>
                            )}


                            {(record.planningApplicationNumber ||
                              (Array.isArray(
                                record.planningApplicationNumbers
                              ) &&
                                record.planningApplicationNumbers[0])) && (
                              <div className="admin-record-meta">
                                APPLICATION · {
                                  record.planningApplicationNumber ||
                                  record.planningApplicationNumbers[0]
                                }
                              </div>
                            )}


                            {tab ===
                              'news' && (
                              <>
                                {(record.category ===
                                  'ttc'
                                  ? (
                                      record.ttcSourceTime ||
                                      record.publishedAt
                                    )
                                  : (
                                      record.publishedAt ||
                                      record.firstSeenAt ||
                                      record.receivedAt
                                    )) && (
                                  <div className="admin-record-meta">
                                    SOURCE TIME · {
                                      formatTorontoNewsTimestamp(
                                        record.category ===
                                          'ttc'
                                          ? (
                                              record.ttcSourceTime ||
                                              record.publishedAt
                                            )
                                          : (
                                              record.publishedAt ||
                                              record.firstSeenAt ||
                                              record.receivedAt
                                            )
                                      )
                                    }
                                  </div>
                                )}

                                {newsroomAction ===
                                  'update' &&
                                  record.sourceUpdatedAt && (
                                  <div className="admin-record-meta">
                                    UPDATED · {
                                      formatTorontoNewsTimestamp(
                                        record.sourceUpdatedAt
                                      )
                                    }
                                  </div>
                                )}

                                {(record.lastCheckedAt ||
                                  record.lastSeenAt) && (
                                  <div className="admin-record-meta">
                                    LAST CHECKED · {
                                      formatTorontoNewsTimestamp(
                                        record.lastCheckedAt ||
                                        record.lastSeenAt
                                      )
                                    }
                                  </div>
                                )}

                                {record.resolutionDetectedAt && (
                                  <div className="admin-record-meta">
                                    RESOLUTION DETECTED · {
                                      formatTorontoNewsTimestamp(
                                        record.resolutionDetectedAt
                                      )
                                    }
                                  </div>
                                )}
                              </>
                            )}


                            {nowServingLead && (
                              <>
                                <div className="admin-record-meta">
                                  RESTAURANT LEAD · NOWSERVINGTO · UNVERIFIED
                                </div>

                                {record.cuisine && (
                                  <div className="admin-record-meta">
                                    CUISINE · {
                                      String(
                                        record.cuisine
                                      )
                                        .toUpperCase()
                                    }
                                  </div>
                                )}

                                {record.sourceFirstSeenLabel && (
                                  <div className="admin-record-meta">
                                    SOURCE FIRST SEEN · {
                                      String(
                                        record.sourceFirstSeenLabel
                                      )
                                        .toUpperCase()
                                    }
                                  </div>
                                )}

                                <div className="admin-record-meta">
                                  PIN · CONFIRM IN EDITOR
                                </div>
                              </>
                            )}


                            {tab !==
                              'news' &&
                              record.publishedAt && (
                              <div className="admin-record-meta">
                                PUBLISHED · {
                                  formatTorontoNewsTimestamp(
                                    record.publishedAt
                                  )
                                }
                              </div>
                            )}


                            {isTpsNewsroomRecord(
                              record
                            ) &&
                              (record.caseNumber ||
                                record.incidentNumber ||
                                record.goNumber) && (
                              <div className="admin-record-meta">
                                CASE # {
                                  record.caseNumber ||
                                  record.incidentNumber ||
                                  record.goNumber
                                }
                              </div>
                            )}


                            {isTpsNewsroomRecord(record) ? (
                              <TpsNewsroomPhotoGallery
                                key={record.id}
                                record={{ ...displayRecord, sourceUrl: policeSourceLink || displayRecord.sourceUrl }}
                                fallbackUrls={[
                                  ...(Array.isArray(incomingRecord?.imageUrls) ? incomingRecord.imageUrls : []),
                                  ...(Array.isArray(record?.imageUrls) ? record.imageUrls : []),
                                  policePreviewImageUrl,
                                ]}
                              />
                            ) : (displayRecord.imageUrl ? (
                              <img src={normalizeSourceUrl(displayRecord.imageUrl)} alt="News preview"
                                loading="lazy" style={{ display: 'block', width: '100%', maxWidth: 420,
                                  maxHeight: 260, objectFit: 'contain', margin: '12px 0', borderRadius: 4 }} />
                            ) : null)}


                            {tab ===
                              'news' &&
                              newsroomAction ===
                                'new' && (
                              <div className="admin-record-meta">
                                PIN · {
                                  hasRecordCoordinates(
                                    record
                                  )
                                    ? 'READY'
                                    : 'AUTO PLACE ON APPROVE'
                                }
                              </div>
                            )}


                            {tab ===
                              'news' &&
                              (
                                newsroomAction ===
                                  'update' ||
                                newsroomAction ===
                                  'resolve'
                              ) && (
                              <div className="admin-record-meta">
                                {
                                  isTpsNewsroomRecord(
                                    record
                                  ) &&
                                  String(
                                    record?.category ||
                                    ''
                                  )
                                    .toLowerCase() ===
                                    'located'
                                    ? 'LOCATED NOTICE · PUBLIC MISSING PIN ALREADY CLOSED · ACKNOWLEDGE ONLY'
                                    : (
                                        'AUTOMATIC · ' +
                                        (
                                          newsroomAction ===
                                            'resolve'
                                            ? 'PUBLIC PIN ALREADY CLOSED'
                                            : 'TPS UPDATE · EDIT AND APPROVE TO PUBLISH'
                                        )
                                      )
                                }
                              </div>
                            )}


                            {(displayRecord.source ||
                              record.source || policeSourceLink) && (
                              <div className="admin-record-meta">
                                SOURCE · {(policeSourceLink || displayRecord.sourceUrl ||
                                  record.sourceUrl)
                                  ? (
                                      <a
                                        href={
                                          policeSourceLink || normalizeSourceUrl(
                                            displayRecord.sourceUrl || record.sourceUrl
                                          )
                                        }
                                        target="_blank"
                                        rel="noreferrer noopener"
                                      >
                                        {
                                          displayRecord.source ||
                                          record.source ||
                                          'Toronto Police Service'
                                        }
                                      </a>
                                    )
                                  : (
                                      displayRecord.source ||
                                      record.source
                                    )}
                              </div>
                            )}


                            <div className="admin-record-actions">
                              {nowServingLead
                                ? (
                                    <>
                                      <button
                                        type="button"
                                        className="admin-review-approve"
                                        onClick={() =>
                                          editReview(
                                            record
                                          )
                                        }
                                      >
                                        EDIT LEAD
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() =>
                                          rejectReview(
                                            record
                                          )
                                        }
                                      >
                                        REJECT
                                      </button>
                                    </>
                                  )
                                : (
                                    <>
                                      <button
                                        type="button"
                                        className="admin-review-approve"
                                        disabled={
                                          approvingReviewId ===
                                            record.id ||
                                          (
                                            tab ===
                                              'new' &&
                                            isFarmersMarketRecord(
                                              record
                                            ) &&
                                            getFarmersMarketMissingScheduleFields(
                                              record
                                            ).length >
                                              0
                                          )
                                        }
                                        onClick={() =>
                                          approveReview(
                                            record
                                          )
                                        }
                                      >
                                        {
                                          approvingReviewId ===
                                          record.id
                                            ? 'PLACING…'
                                            : tab ===
                                                'news'
                                              ? getNewsroomApproveLabel(
                                                  record
                                                )
                                              : (
                                                  isFarmersMarketRecord(
                                                    record
                                                  ) &&
                                                  getFarmersMarketMissingScheduleFields(
                                                    record
                                                  ).length >
                                                    0
                                                    ? 'DATES NEEDED'
                                                    : 'APPROVE'
                                                )
                                        }
                                      </button>

                                      {!(
                                        tab ===
                                          'news' &&
                                        (
                                          newsroomAction ===
                                            'update' ||
                                          newsroomAction ===
                                            'resolve'
                                        )
                                      ) && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              editReview(
                                                record
                                              )
                                            }
                                          >
                                            EDIT
                                          </button>

                                          <button
                                            type="button"
                                            onClick={() =>
                                              rejectReview(
                                                record
                                              )
                                            }
                                          >
                                            REJECT
                                          </button>
                                        </>
                                      )}

                                      {tab ===
                                        'news' &&
                                        isTpsNewsroomRecord(
                                          record
                                        ) &&
                                        (
                                          newsroomAction ===
                                            'update' ||
                                          newsroomAction ===
                                            'resolve'
                                        ) &&
                                        record.policeRemovalAcknowledgement !== true && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            rejectReview(
                                              record
                                            )
                                          }
                                        >
                                          REJECT
                                        </button>
                                      )}
                                    </>
                                  )}
                            </div>
                          </article>
                        )
                      }
                    )}

                  </div>
                )
              )}
            </div>
          )}


          {recordsPanel ===
            'published' && (
            <div className="admin-published-section">
              {tab ===
                'historic' && (
                <div className="admin-review-type-filters">
                  <button
                    type="button"
                    className={
                      historicRecordFilter ===
                        'drafts'
                        ? 'admin-review-type-filter admin-review-type-filter-active'
                        : 'admin-review-type-filter'
                    }
                    onClick={() =>
                      setHistoricRecordFilter(
                        'drafts'
                      )
                    }
                  >
                    DRAFTS
                    <span>
                      {
                        historicDraftCount
                      }
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      historicRecordFilter ===
                        'published'
                        ? 'admin-review-type-filter admin-review-type-filter-active'
                        : 'admin-review-type-filter'
                    }
                    onClick={() =>
                      setHistoricRecordFilter(
                        'published'
                      )
                    }
                  >
                    PUBLISHED ARCHIVE
                    <span>
                      {
                        historicPublishedCount
                      }
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      historicRecordFilter ===
                        'last-batch'
                        ? 'admin-review-type-filter admin-review-type-filter-active'
                        : 'admin-review-type-filter'
                    }
                    disabled={
                      historicLastBatchExistingCount ===
                        0
                    }
                    onClick={() =>
                      setHistoricRecordFilter(
                        'last-batch'
                      )
                    }
                  >
                    LAST BATCH ADDED
                    <span>
                      {
                        historicLastBatchExistingCount
                      }
                    </span>
                  </button>


                </div>
              )}
              {tab ===
                'new' && (
                <div className="admin-review-type-filters">
                  {[
                    [
                      'all',
                      'ALL',
                    ],

                    [
                      'business',
                      'BUSINESSES',
                    ],

                    [
                      'top-eats',
                      'TOP EATS',
                    ],

                    [
                      'community',
                      'COMMUNITY',
                    ],
                  ].map(
                    ([
                      value,
                      label,
                    ]) => (
                      <button
                        type="button"
                        className={
                          newTypeFilter ===
                          value
                            ? 'admin-review-type-filter admin-review-type-filter-active'
                            : 'admin-review-type-filter'
                        }
                        key={
                          value
                        }
                        onClick={() =>
                          setNewTypeFilter(
                            value
                          )
                        }
                      >
                        {label}

                        <span>
                          {
                            publishedNewTypeCounts[
                              value
                            ] ||
                            0
                          }
                        </span>
                      </button>
                    )
                  )}
                </div>
              )}


              {tab ===
                'historic' && (
                <div
                  style={{
                    display:
                      'grid',

                    gridTemplateColumns:
                      'repeat(2, minmax(0, 1fr))',

                    gap:
                      '8px',

                    margin:
                      '10px 0 14px',
                  }}
                >
                  <label className="admin-field">
                    <span>
                      CATEGORY
                    </span>

                    <select
                      value={
                        selectedHistoricCategoryId
                      }
                      onChange={
                        (
                          event
                        ) => {
                          setSelectedHistoricCategoryId(
                            event.target.value
                          )

                          setSelectedHistoricLayerId(
                            ''
                          )
                        }
                      }
                    >
                      <option value="">
                        ALL CATEGORIES
                      </option>

                      {cityHistoricCategories.map(
                        (
                          category
                        ) => (
                          <option
                            key={
                              category.id
                            }
                            value={
                              category.id
                            }
                          >
                            {category.title}
                          </option>
                        )
                      )}
                    </select>
                  </label>


                  <label className="admin-field">
                    <span>
                      SUBCATEGORY
                    </span>

                    <select
                      value={
                        selectedHistoricLayerId
                      }
                      onChange={
                        (
                          event
                        ) =>
                          setSelectedHistoricLayerId(
                            event.target.value
                          )
                      }
                    >
                      <option value="">
                        ALL SUBCATEGORIES
                      </option>

                      {selectedCategoryHistoricLayers.map(
                        (
                          layer
                        ) => {
                          const count =
                            historicItems.filter(
                              (record) =>
                                historicRecordHasLayer(
                                  record,
                                  layer.id
                                )
                            )
                              .length


                          return (
                            <option
                              key={
                                layer.id
                              }
                              value={
                                layer.id
                              }
                            >
                              {layer.title} · {count}
                            </option>
                          )
                        }
                      )}
                    </select>
                  </label>
                </div>
              )}


              <div className="admin-section-heading">
              {tab ===
                'historic'
                ? (
                    historicRecordFilter ===
                      'drafts'
                      ? 'DRAFTS'
                      : historicRecordFilter ===
                          'last-batch'
                        ? 'LAST BATCH ADDED'
                        : 'PUBLISHED ARCHIVE'
                  )
                : 'PUBLISHED'} · {
                filteredPublishedRecords.length
              }

              {tab ===
                'news' &&
                filteredPublishedRecords.length !==
                  sortedRecords.length && (
                <>
                  {' / '}
                  {
                    sortedRecords.length
                  }
                </>
              )}
            </div>


            {tab ===
              'news' && (
              <div className="admin-review-type-filters">
                {[
                  [
                    'all',
                    'ALL',
                    '',
                  ],

                  [
                    'police',
                    'POLICE',
                    '🚔',
                  ],

                  [
                    'fire',
                    'FIRE',
                    '🚒',
                  ],

                  [
                    'transit',
                    'TRANSIT',
                    '🚌',
                  ],

                  [
                    'other',
                    'OTHER',
                    '•',
                  ],
                ].map(
                  ([
                    value,
                    label,
                    icon,
                  ]) => (
                    <button
                      type="button"
                      className={
                        publishedNewsSourceFilter ===
                        value
                          ? 'admin-review-type-filter admin-review-type-filter-active'
                          : 'admin-review-type-filter'
                      }
                      key={
                        value
                      }
                      onClick={() =>
                        setPublishedNewsSourceFilter(
                          value
                        )
                      }
                    >
                      {icon
                        ? `${icon} ${label}`
                        : label}

                      <span>
                        {
                          publishedNewsSourceCounts[
                            value
                          ] ||
                          0
                        }
                      </span>
                    </button>
                  )
                )}
              </div>
            )}


            {tab ===
              'news' && (
              <>
                <div className="admin-review-type-filters">
                  {[
                    [
                      'all',
                      'ALL STATUS',
                    ],

                    [
                      'live',
                      'LIVE',
                    ],

                    [
                      'unpublished',
                      'UNPUBLISHED',
                    ],
                  ].map(
                    ([
                      value,
                      label,
                    ]) => (
                      <button
                        type="button"
                        className={
                          publishedNewsStatusFilter ===
                          value
                            ? 'admin-review-type-filter admin-review-type-filter-active'
                            : 'admin-review-type-filter'
                        }
                        key={
                          value
                        }
                        onClick={() =>
                          setPublishedNewsStatusFilter(
                            value
                          )
                        }
                      >
                        {label}

                        <span>
                          {
                            publishedNewsStatusCounts[
                              value
                            ] ||
                            0
                          }
                        </span>
                      </button>
                    )
                  )}
                </div>


                <div
                  style={{
                    display:
                      'grid',

                    gridTemplateColumns:
                      'minmax(180px, 1fr) minmax(150px, 220px)',

                    gap:
                      '8px',

                    margin:
                      '8px 0 14px',
                  }}
                >
                  <input
                    type="search"
                    value={
                      publishedNewsSearch
                    }
                    onChange={
                      (
                        event
                      ) =>
                        setPublishedNewsSearch(
                          event.target.value
                        )
                    }
                    placeholder="Search published stories…"
                    aria-label="Search published stories"
                  />


                  <select
                    value={
                      publishedNewsSort
                    }
                    onChange={
                      (
                        event
                      ) =>
                        setPublishedNewsSort(
                          event.target.value
                        )
                    }
                    aria-label="Sort published stories"
                  >
                    <option value="activity">
                      LATEST ACTIVITY
                    </option>

                    <option value="newest">
                      NEWEST SOURCE TIME
                    </option>

                    <option value="expires">
                      EXPIRES SOONEST
                    </option>

                    <option value="title">
                      TITLE A–Z
                    </option>
                  </select>
                </div>
              </>
            )}


            {filteredPublishedRecords.length ===
              0 && (
              <div className="admin-empty">
                {tab ===
                  'historic'
                  ? (
                      historicRecordFilter ===
                        'drafts'
                        ? 'NO HISTORIC DRAFTS YET.'
                        : historicRecordFilter ===
                            'last-batch'
                          ? 'NO SAVED LAST BATCH YET.'
                          : 'NOTHING PUBLISHED YET.'
                    )
                  : 'NOTHING PUBLISHED YET.'}
              </div>
            )}


            {filteredPublishedRecords.map(
              (record) => (
                <article
                  className={
                    record.active ===
                    false
                      ? 'admin-record admin-record-inactive'
                      : 'admin-record'
                  }
                  key={
                    record.id
                  }
                >
                  <div className="admin-record-top">
                    <span className="admin-record-type">
                      {tab ===
                        'news'
                        ? (
                            `${getNewsroomSourceIcon(
                              record
                            )} ` +
                            `${getNewsroomSourceLabel(
                              record
                            )}` +
                            (
                              record.category &&
                              record.category !==
                                'ttc' &&
                              record.category !==
                                'fire'
                                ? (
                                    ' · ' +
                                    String(
                                      record.category
                                    )
                                      .replace(
                                        /-/g,
                                        ' '
                                      )
                                      .toUpperCase()
                                  )
                                : ''
                            )
                          )
                        : (
                            tab ===
                              'historic'
                              ? (
                                  `${getHistoricPinIcon(
                                    record.pinIcon
                                  ).emoji} ` +
                                  (
                                    record.category ||
                                    tabLabel(
                                      tab
                                    )
                                  )
                                )
                              : (
                                  record.category ||
                                  tabLabel(
                                    tab
                                  )
                                )
                          )}
                    </span>

                    <span className="admin-record-status">
                      {record.active ===
                      false
                        ? 'DRAFT'
                        : 'LIVE'}
                    </span>
                  </div>


                  <h2>
                    {
                      record.title
                    }
                  </h2>


                  {(record.intersection ||
                    record.location) && (
                    <div className="admin-record-location">
                      {
                        record.intersection ||
                        record.location
                      }
                    </div>
                  )}


                  {record.description && (
                    <p>
                      {
                        getAdminDisplayDescription(
                          record
                        )
                      }
                    </p>
                  )}



                  {record.imageUrl && (
                    <img
                      src={
                        normalizeSourceUrl(
                          record.imageUrl
                        )
                      }
                      alt=""
                      loading="lazy"
                      onError={
                        (event) => {
                          event.currentTarget.style.display =
                            'none'
                        }
                      }
                      style={{
                        display:
                          'block',

                        width:
                          '100%',

                        maxWidth:
                          '420px',

                        maxHeight:
                          '260px',

                        objectFit:
                          'cover',

                        margin:
                          '12px 0',

                        borderRadius:
                          '4px',
                      }}
                    />
                  )}


                  <div className="admin-record-meta">
                    {tab ===
                      'news' &&
                      formatTorontoNewsTimestamp(
                        record.publishedAt
                      )}

                    {tab ===
                      'news' &&
                      record.lastNewsroomAction ===
                        'update' &&
                      record.sourceUpdatedAt && (
                      <>
                        {' · UPDATED '}
                        {
                          formatTorontoNewsTimestamp(
                            record.sourceUpdatedAt
                          )
                        }
                      </>
                    )}

                    {tab ===
                      'new' &&
                      record.status}

                    {tab ===
                      'historic' && (
                      <>
                        {
                          historicDateLabel(
                            record
                          )
                        }
                        {' · '}
                        {String(
                          record.editorialStatus ||
                          (
                            record.active ===
                              false
                              ? 'draft'
                              : 'published'
                          )
                        )
                          .replace(
                            /-/g,
                            ' '
                          )
                          .toUpperCase()}
                      </>
                    )}
                  </div>


                  {tab ===
                    'news' &&
                    getNewsExpiresAt(
                      record
                    ) && (
                    <div className="admin-record-meta">
                      EXPIRES · {
                        formatTorontoNewsTimestamp(
                          getNewsExpiresAt(
                            record
                          )
                        )
                      }
                      {' · '}
                      {
                        formatRemainingNewsTime(
                          record
                        )
                      }
                    </div>
                  )}


                  {tab ===
                    'historic' && (
                    <div className="admin-record-placement">
                      {
                        getHistoricPlacementSummary({
                          city,

                          record:
                            normalizeHistoricRecord(
                              record
                            ),
                        })
                          .title
                      }
                    </div>
                  )}


                  {record.pinPositionMode ===
                    'custom' && (
                    <div className="admin-record-placement">
                      CUSTOM PIN
                    </div>
                  )}


                  <div className="admin-record-actions">
                    <button
                      type="button"
                      className={
                        record.active ===
                          false
                          ? 'admin-review-approve'
                          : 'admin-review-reject'
                      }
                      onClick={() =>
                        toggleRecord(
                          record.id
                        )
                      }
                    >
                      {record.active ===
                      false
                        ? 'PUBLISH'
                        : 'UNPUBLISH'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        editRecord(
                          record
                        )
                      }
                    >
                      EDIT
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        deleteRecord(
                          record.id
                        )
                      }
                    >
                      {tab ===
                        'historic'
                        ? 'DELETE PIN EVERYWHERE'
                        : 'DELETE'}
                    </button>
                  </div>
                </article>
              )
            )}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}


export default AdminRoom
