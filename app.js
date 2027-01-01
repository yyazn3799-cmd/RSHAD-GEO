'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const state = { map: null, marker: null, circle: null, imagery: null, streets: null, point: null, radius: 25, requestBusy: false, previewMap: null, previewMarker: null, previewCircle: null, previewImagery: null, radarOverlay: null };
  const API_BASE = 'https://rshad-geo-api.yyazn3799.workers.dev';
  const STAC_SEARCH_URL = `${API_BASE}/stac/search`;

  function setStatus(message, kind = 'ready') {
    const el = $('scanStatus');
    el.textContent = message;
    el.style.color = kind === 'error' ? '#ed8d82' : kind === 'success' ? '#7de0c4' : '#e8bd68';
    $('connectionStatus').textContent = kind === 'error' ? '● تحقق من الاتصال' : '● جاهز';
  }

  function validCoordinates(lat, lon) {
    return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  }

  function updateReadout() {
    if (!state.point) {
      $('selectedReadout').textContent = 'لم يتم تحديد موقع بعد';
      return;
    }
    $('latitude').value = state.point.lat.toFixed(7);
    $('longitude').value = state.point.lng.toFixed(7);
    $('selectedReadout').textContent = `الموقع: ${state.point.lat.toFixed(7)}, ${state.point.lng.toFixed(7)} | نصف القطر: ${state.radius} م`;
  }

  function drawArea() {
    if (!state.point) return;
    const rawRadius = Number($('radius').value);
    if (!Number.isFinite(rawRadius) || rawRadius < 10 || rawRadius > 100000) {
      setStatus('أدخل نصف قطر بين 10 و100000 متر.', 'error');
      return;
    }
    state.radius = rawRadius;
    if (state.marker) state.marker.setLatLng(state.point);
    else state.marker = L.marker(state.point).addTo(state.map);
    if (state.circle) state.circle.setLatLng(state.point).setRadius(state.radius);
    else state.circle = L.circle(state.point, { radius: state.radius, color: '#ffb44c', weight: 2, fillColor: '#ffb44c', fillOpacity: 0.12 }).addTo(state.map);
    updateReadout();
  }

  function selectPoint(lat, lng, zoom = true) {
    if (!validCoordinates(lat, lng)) {
      setStatus('الإحداثيات غير صحيحة. تحقق من خط العرض والطول.', 'error');
      return;
    }
    state.point = L.latLng(lat, lng);
    drawArea();
    if (zoom) state.map.setView(state.point, Math.max(state.map.getZoom(), 16));
    setStatus('تم تحديد الموقع. يمكنك الآن فحص توفر المشاهد الفضائية.', 'success');
  }

  function initMap() {
    state.map = L.map('map', { worldCopyJump: true, zoomControl: true }).setView([20, 0], 2);
    state.imagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19, attribution: 'Tiles © Esri — Sources: Esri, Maxar, Earthstar Geographics'
    }).addTo(state.map);
    state.streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap contributors'
    });
    state.map.on('click', (event) => selectPoint(event.latlng.lat, event.latlng.lng, false));
    $('layerSatellite').addEventListener('change', (event) => {
      if (event.target.checked && !state.map.hasLayer(state.imagery)) state.imagery.addTo(state.map);
      if (!event.target.checked && state.map.hasLayer(state.imagery)) state.map.removeLayer(state.imagery);
      if (!event.target.checked && !state.map.hasLayer(state.streets)) state.streets.addTo(state.map);
      if (event.target.checked && state.map.hasLayer(state.streets)) state.map.removeLayer(state.streets);
    });
  }

  function openSatellitePreview() {
    const dialog = $('satelliteDialog');
    if (!dialog) return;
    if (!$('layerSatellite').checked) {
      $('layerSatellite').checked = true;
      state.imagery.addTo(state.map);
      if (state.map.hasLayer(state.streets)) state.map.removeLayer(state.streets);
    }
    const center = state.point || state.map.getCenter();
    const zoom = state.point ? Math.max(state.map.getZoom(), 15) : state.map.getZoom();
    $('satellitePreviewInfo').textContent = state.point
      ? `الموقع المحدد: ${state.point.lat.toFixed(7)}, ${state.point.lng.toFixed(7)} | نصف القطر: ${state.radius} متر`
      : 'لم تحدد نقطة بعد؛ تعرض المعاينة مركز الخريطة الحالي.';
    if (!dialog.open) dialog.showModal();
    if (!state.previewMap) {
      state.previewMap = L.map('satellitePreviewMap', { zoomControl: true }).setView(center, zoom);
      state.previewImagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: 'Tiles © Esri — Sources: Esri, Maxar, Earthstar Geographics'
      }).addTo(state.previewMap);
    } else {
      state.previewMap.setView(center, zoom);
    }
    if (state.previewMarker) state.previewMap.removeLayer(state.previewMarker);
    if (state.previewCircle) state.previewMap.removeLayer(state.previewCircle);
    if (state.point) {
      state.previewMarker = L.marker(state.point).addTo(state.previewMap);
      state.previewCircle = L.circle(state.point, {
        radius: state.radius, color: '#ffb44c', weight: 2,
        fillColor: '#ffb44c', fillOpacity: 0.12
      }).addTo(state.previewMap);
    }
    window.setTimeout(() => state.previewMap && state.previewMap.invalidateSize(), 120);
  }

  function circlePolygon(lat, lon, radiusM, steps = 48) {
    const points = [];
    const earthRadius = 6378137;
    const latRad = lat * Math.PI / 180;
    const lonRad = lon * Math.PI / 180;
    const angular = radiusM / earthRadius;
    for (let i = 0; i <= steps; i++) {
      const bearing = 2 * Math.PI * i / steps;
      const lat2 = Math.asin(Math.sin(latRad) * Math.cos(angular) + Math.cos(latRad) * Math.sin(angular) * Math.cos(bearing));
      const lon2 = lonRad + Math.atan2(Math.sin(bearing) * Math.sin(angular) * Math.cos(latRad), Math.cos(angular) - Math.sin(latRad) * Math.sin(lat2));
      points.push([lon2 * 180 / Math.PI, lat2 * 180 / Math.PI]);
    }
    return { type: 'Polygon', coordinates: [points] };
  }

  function addResult(title, description, href, label = 'فتح سجل البيانات') {
    const item = document.createElement('article');
    item.className = 'result-item';
    const heading = document.createElement('strong');
    heading.textContent = title;
    const details = document.createElement('small');
    details.textContent = description;
    item.append(heading, details);
    if (href) appendLink(item, href, label);
    $('results').append(item);
    return item;
  }

  function appendLink(container, href, label) {
    if (!href || typeof href !== 'string') return;
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = label;
    container.append(link);
  }

  function assetText(key, asset) {
    return `${key || ''} ${asset?.title || ''} ${asset?.description || ''} ${asset?.href || ''}`.toLowerCase();
  }

  function findPolarizationAssets(assets, polarization) {
    const token = new RegExp(`(^|[^a-z0-9])${polarization.toLowerCase()}([^a-z0-9]|$)`, 'i');
    return Object.entries(assets || {}).filter(([key, asset]) => token.test(assetText(key, asset)) && asset?.href);
  }

  function findThumbnailAsset(assets) {
    const entries = Object.entries(assets || {});
    return entries.find(([key, asset]) => {
      const roles = Array.isArray(asset?.roles) ? asset.roles.join(' ').toLowerCase() : '';
      return /thumbnail|overview|quicklook|preview/.test(`${key} ${roles}`) && asset?.href;
    });
  }

  function isTiffAsset(asset) {
    const type = String(asset?.type || '').toLowerCase();
    const href = String(asset?.href || '').toLowerCase();
    return /tiff|geotiff/.test(type) || /\.tif(f)?($|[?#])/.test(href);
  }

  function addRadarAssets(container, assets) {
    const vv = findPolarizationAssets(assets, 'vv');
    const vh = findPolarizationAssets(assets, 'vh');
    const block = document.createElement('div');
    block.className = 'radar-assets';
    const heading = document.createElement('b');
    heading.textContent = 'أصول Sentinel-1 الرادارية';
    block.append(heading);

    [['VV', vv], ['VH', vh]].forEach(([name, matches]) => {
      const row = document.createElement('div');
      row.className = 'radar-asset-row';
      const label = document.createElement('span');
      label.textContent = `${name}: ${matches.length ? 'متاح في سجل المنتج' : 'لم يُعثر على أصل مستقل بهذا الاسم'}`;
      row.append(label);
      matches.forEach(([key, asset], index) => {
        const assetName = asset.title || key || name;
        appendLink(row, asset.href, `فتح/تنزيل ${name} ${index + 1}`);
        if (isTiffAsset(asset)) {
          const preview = document.createElement('button');
          preview.type = 'button';
          preview.className = 'radar-preview-btn';
          preview.textContent = `معاينة ${name}`;
          preview.addEventListener('click', () => previewRadarAsset(asset.href, `${name} — ${assetName}`));
          row.append(preview);
        }
      });
      block.append(row);
    });

    const otherAssets = Object.entries(assets || {}).filter(([key, asset]) => asset?.href && !findPolarizationAssets({ [key]: asset }, 'vv').length && !findPolarizationAssets({ [key]: asset }, 'vh').length);
    if (!vv.length && !vh.length) {
      const warning = document.createElement('small');
      warning.textContent = 'لم تُسمَّ أصول VV/VH بوضوح في هذا السجل. روابط الأصول الأخرى أدناه للفحص اليدوي.';
      block.append(warning);
    }
    otherAssets.slice(0, 5).forEach(([key, asset]) => appendLink(block, asset.href, `أصل إضافي: ${asset.title || key}`));
    container.append(block);
  }

  function stretchToCanvas(values, width, height, canvas) {
    const samples = [];
    const stride = Math.max(1, Math.floor(values.length / 12000));
    for (let i = 0; i < values.length; i += stride) {
      const value = Number(values[i]);
      if (Number.isFinite(value)) samples.push(value);
    }
    if (!samples.length) throw new Error('لا توجد قيم رقمية صالحة داخل الصورة.');
    samples.sort((a, b) => a - b);
    const low = samples[Math.floor((samples.length - 1) * 0.02)];
    const high = samples[Math.floor((samples.length - 1) * 0.98)];
    const range = high > low ? high - low : 1;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const imageData = context.createImageData(width, height);
    for (let i = 0; i < values.length; i++) {
      const value = Number(values[i]);
      const gray = Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round((value - low) / range * 255))) : 0;
      const p = i * 4;
      imageData.data[p] = gray;
      imageData.data[p + 1] = gray;
      imageData.data[p + 2] = gray;
      imageData.data[p + 3] = 255;
    }
    context.putImageData(imageData, 0, 0);
  }

async function previewRadarAsset(href, title) {
  const dialog = $('radarDialog');
  const canvas = $('radarCanvas');
  const status = $('radarPreviewStatus');
  const mapButton = $('showRadarOnMapBtn');

  status.textContent = 'جارٍ فحص ملف الرادار ومستويات المعاينة...';
  $('radarDialogTitle').textContent = title;
  mapButton.disabled = true;

  if (!dialog.open) dialog.showModal();

  let stage = 'بدء الاتصال';
  let diagnostic = '';

  try {
    if (!window.GeoTIFF) {
      throw new Error('مكتبة GeoTIFF لم تُحمّل.');
    }

    stage = 'فتح رابط الملف';

    const tiff = await window.GeoTIFF.fromUrl(href, {
      forceXHR: true,
      maxRanges: 0
    });

    stage = 'فحص عدد مستويات الصورة';

    const imageCount = await tiff.getImageCount();

    if (!imageCount) {
      throw new Error('لم يتم العثور على صور داخل ملف GeoTIFF.');
    }

    const baseImage = await tiff.getImage(0);
    const baseWidth = baseImage.getWidth();
    const baseHeight = baseImage.getHeight();

    const levels = [];
    const candidates = [];

    for (let i = 0; i < imageCount; i++) {
      stage = `فحص المستوى ${i + 1} من ${imageCount}`;

      const image = await tiff.getImage(i);
      const fd = image.fileDirectory;

      const width = image.getWidth();
      const height = image.getHeight();

      const compression = fd.getValue('Compression') || 1;
      const subfileType = fd.getValue('SubfileType') || 0;
      const newSubfileType = fd.getValue('NewSubfileType') || 0;

      const isOverview =
        i > 0 &&
        (subfileType === 2 || (newSubfileType & 1) !== 0) &&
        width < baseWidth &&
        height < baseHeight;

      const pixels = width * height;

      levels.push(
        `المستوى ${i}: ${width}×${height}، ضغط ${compression}` +
        (isOverview ? ' (Overview)' : '')
      );

      if (isOverview && pixels <= 1200000) {
        candidates.push({
          image,
          width,
          height,
          pixels,
          index: i
        });
      }
    }

    diagnostic =
      `عدد المستويات: ${imageCount} | ` +
      `الأصل: ${baseWidth}×${baseHeight}\n` +
      levels.join('\n');

    if (!candidates.length) {
      canvas.width = 1;
      canvas.height = 1;

      status.textContent =
        'تم فحص مستويات الملف، لكن لم نعثر على Overview ' +
        'صغير وآمن للمعاينة. لم نحاول تحميل الصورة الأصلية.\n' +
        diagnostic;

      return;
    }

    candidates.sort((a, b) => b.pixels - a.pixels);

    const selected = candidates[0];
    const image = selected.image;

    stage = `قراءة مستوى المعاينة رقم ${selected.index}`;

    status.textContent =
      `تم العثور على مستوى مصغّر: ` +
      `${selected.width}×${selected.height}. جارٍ قراءته...`;

    const raster = await image.readRasters({
      samples: [0]
    });

    stage = 'تحويل البيانات إلى صورة';

    stretchToCanvas(
      raster[0],
      selected.width,
      selected.height,
      canvas
    );

    const fd = image.fileDirectory;
    const baseFD = baseImage.fileDirectory;

    const geoKeys = baseImage.getGeoKeys
      ? baseImage.getGeoKeys()
      : {};

    let bbox = null;
    let epsg =
      geoKeys.ProjectedCSTypeGeoKey ||
      geoKeys.GeographicTypeGeoKey ||
      null;

    // محاولة استخراج الحدود بالطريقة المعتادة أولاً
    try {
      bbox = image.getBoundingBox();
    } catch (_) {
      try {
        bbox = baseImage.getBoundingBox();
      } catch (_) {
        bbox = null;
      }
    }

    // عند غياب التحويل affine نستخرج الحدود من نقاط الربط الأصلية
    if (!bbox || bbox.length !== 4) {
      const tiepoint = baseFD.getValue('ModelTiepoint');

      const values = tiepoint
        ? (Array.isArray(tiepoint) || ArrayBuffer.isView(tiepoint)
            ? Array.from(tiepoint)
            : Object.values(tiepoint))
        : [];

      const longitudes = [];
      const latitudes = [];

      for (let i = 0; i + 5 < values.length; i += 6) {
        const lon = Number(values[i + 3]);
        const lat = Number(values[i + 4]);

        if (
          Number.isFinite(lon) &&
          Number.isFinite(lat) &&
          lon >= -180 && lon <= 180 &&
          lat >= -90 && lat <= 90
        ) {
          longitudes.push(lon);
          latitudes.push(lat);
        }
      }

      if (longitudes.length >= 4) {
        bbox = [
          Math.min(...longitudes),
          Math.min(...latitudes),
          Math.max(...longitudes),
          Math.max(...latitudes)
        ];
        epsg = 4326;
      }
    }

    if (
      bbox &&
      bbox.length === 4 &&
      bbox.every(Number.isFinite)
    ) {
      mapButton.dataset.bbox = JSON.stringify(bbox);
      mapButton.dataset.epsg = epsg || '';
      mapButton.disabled = false;
    } else {
      mapButton.disabled = true;
    }

    status.textContent =
      `نجحت قراءة مستوى المعاينة المصغّر.\n` +
      `الأبعاد: ${selected.width}×${selected.height}\n` +
      `معرّف الضغط: ${fd.getValue('Compression')}\n` +
      (bbox
        ? `تم استخراج الحدود من بيانات الصورة: ${JSON.stringify(bbox)}\n` +
          `نظام الإحداثيات: EPSG:${epsg}\n` +
          `ملاحظة: الحدود مستطيلة تقريبية مستخرجة من نقاط الربط.`
        : 'لم نتمكن من استخراج حدود جغرافية صالحة.');


  } catch (error) {
    mapButton.disabled = true;
    status.textContent =
      `تعذرت معاينة الرادار.\n` +
      `مرحلة الخطأ: ${stage}\n` +
      `التفاصيل: ${error.message || error}\n` +
      diagnostic;
  }
}
  function addRadarPreviewToMap() {
    const button = $('showRadarOnMapBtn');
    const bbox = JSON.parse(button.dataset.bbox || 'null');
    const epsg = Number(button.dataset.epsg);
    if (!bbox || bbox.length !== 4 || !state.map) return;
    let corners = [[bbox[0], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[1]], [bbox[2], bbox[3]]];
    if (epsg && epsg !== 4326 && window.proj4) {
      try {
        if ((epsg >= 32601 && epsg <= 32660) || (epsg >= 32701 && epsg <= 32760)) {
          const zone = epsg % 100;
          const south = epsg >= 32700;
          window.proj4.defs(`EPSG:${epsg}`, `+proj=utm +zone=${zone} ${south ? '+south ' : ''}+datum=WGS84 +units=m +no_defs`);
        }
        const project = (x, y) => window.proj4(`EPSG:${epsg}`, 'EPSG:4326', [x, y]);
        corners = corners.map(([x, y]) => project(x, y));
      } catch (_) { corners = []; }
    }
    if (!corners.length || corners.some(([lon, lat]) => !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90)) {
      $('radarPreviewStatus').textContent += ' تعذر وضعها على الخريطة لأن تحويل الإحداثيات الجغرافية لهذا الملف غير متاح.';
      return;
    }
    const lats = corners.map((point) => point[1]);
    const lons = corners.map((point) => point[0]);
    const bounds = [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]];
    if (state.radarOverlay) state.map.removeLayer(state.radarOverlay);
    state.radarOverlay = L.imageOverlay($('radarCanvas').toDataURL('image/png'), bounds, { opacity: 0.78 }).addTo(state.map);
    $('radarDialog').close();
    state.map.fitBounds(bounds);
  }
function addSentinel2Assets(item, assets) {
  if (!assets || typeof assets !== 'object') return;

  const bands = [
    { code: 'B02', label: 'B02 — الأزرق', pattern: /B0?2/i, alias: /blue/i },
    { code: 'B03', label: 'B03 — الأخضر', pattern: /B0?3/i, alias: /green/i },
    { code: 'B04', label: 'B04 — الأحمر', pattern: /B0?4/i, alias: /red/i },
    { code: 'B08', label: 'B08 — الأشعة تحت الحمراء القريبة', pattern: /B0?8/i, alias: /nir|near.?infrared/i },
    { code: 'B11', label: 'B11 — SWIR 1', pattern: /B11/i, alias: /swir.?1/i },
    { code: 'B12', label: 'B12 — SWIR 2', pattern: /B12/i, alias: /swir.?2/i }
  ];

  const entries = Object.entries(assets).filter(
    ([, asset]) => asset && asset.href
  );

  const container = document.createElement('div');
  container.className = 'radar-assets';

  const used = new Set();
  let found = 0;

  bands.forEach((band) => {
    const match = entries.find(([key, asset]) => {
      const text = [
        key,
        asset.title || '',
        asset.description || '',
        asset.href
      ].join(' ');

      return !used.has(asset.href) &&
        (band.pattern.test(text) || band.alias.test(text));
    });

    if (match) {
      const [key, asset] = match;
      used.add(asset.href);

      appendLink(
        container,
        asset.href,
        `${band.label} — ${asset.title || key}`
      );

      found++;
    }
  });

  if (found === 0) {
    const message = document.createElement('p');
    message.textContent =
      'لم يتم العثور على الحزم الطيفية المطلوبة ضمن أصول هذه النتيجة.';
    container.appendChild(message);
  }

  item.appendChild(container);
}
  async function searchCollection(collection, label, geometry, dateRange, cloudFilter) {
    const body = {
      collections: [collection],
      intersects: geometry,
      datetime: dateRange,
      limit: 10,
      sortby: [{ field: 'properties.datetime', direction: 'desc' }]
    };
    if (cloudFilter) body.query = { 'eo:cloud_cover': { lt: 60 } };
    const response = await fetch(STAC_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/geo+json, application/json'
      },
      body: JSON.stringify(body),
      cache: 'no-store'
    });

    let data;
    try {
      data = await response.json();
    } catch (_) {
      throw new Error(`${label}: أعاد خادم RSHAD GEO استجابة غير مفهومة (HTTP ${response.status}).`);
    }

    if (!response.ok) {
      const reason = data && (data.message || data.details || data.error);
      throw new Error(
        `${label}: ${reason || `تعذر الوصول إلى فهرس البيانات (HTTP ${response.status})`}`
      );
    }

    if (!data || !Array.isArray(data.features)) {
      throw new Error(`${label}: لم يُرجع فهرس Copernicus قائمة مشاهد صالحة.`);
    }
    const features = data.features;
    features.forEach((feature) => {
      const props = feature.properties || {};
      const date = props.datetime ? new Date(props.datetime).toLocaleString('ar') : 'التاريخ غير متاح';
      const cloud = Number.isFinite(props['eo:cloud_cover']) ? ` | الغطاء السحابي: ${Math.round(props['eo:cloud_cover'])}%` : '';
      const platform = props.platform || props.constellation || 'غير محدد';
      const description = `المصدر: ${label} | المنصة: ${platform} | التاريخ: ${date}${cloud}. هذا سجل مشهد متاح، وليس نتيجة كشف تحت الأرض.`;
      const item = addResult(feature.id || 'مشهد فضائي', description, null);
      const assets = feature.assets || {};
      const thumbnail = findThumbnailAsset(assets);
      if (thumbnail) {
        const image = document.createElement('img');
        image.className = 'stac-thumbnail';
        image.loading = 'lazy';
        image.alt = 'صورة معاينة للمشهد الفضائي';
        image.src = thumbnail[1].href;
        image.addEventListener('error', () => image.remove(), { once: true });
        item.append(image);
      }
      if (collection === 'sentinel-1-grd') {
  addRadarAssets(item, assets);
} else if (collection === 'sentinel-2-l2a') {
  addSentinel2Assets(item, assets);
} else if (Object.keys(assets).length) {
  const assetLinks = document.createElement('div');
  assetLinks.className = 'radar-assets';

  Object.entries(assets)
    .filter(([, asset]) => asset?.href)
    .slice(0, 4)
    .forEach(([key, asset]) => {
      appendLink(
        assetLinks,
        asset.href,
        `أصل: ${asset.title || key}`
      );
    });

  item.append(assetLinks);
      }
      const recordUrl = feature.links?.find((link) => link.rel === 'self')?.href || feature.links?.find((link) => link.rel === 'about')?.href;
      if (recordUrl) appendLink(item, recordUrl, 'تفاصيل السجل (JSON)');
    });
    return features.length;
  }

  async function runScan() {
    if (state.requestBusy) return;
    if (!state.point) {
      setStatus('حدد نقطة على الخريطة أولاً.', 'error');
      return;
    }

    const depth = Number($('depth').value);
    if (!Number.isFinite(depth) || depth < 0 || depth > 10000) {
      setStatus('أدخل عمقاً مستهدفاً صحيحاً بين 0 و10000 متر.', 'error');
      return;
    }

    const radiusInput = Number($('radius').value);
    if (!Number.isFinite(radiusInput) || radiusInput < 10 || radiusInput > 100000) {
      setStatus('أدخل نصف قطر بين 10 و100000 متر.', 'error');
      return;
    }
    state.radius = radiusInput;
    drawArea();

    const geometry = circlePolygon(state.point.lat, state.point.lng, state.radius);
    const dateRange = `${new Date(Date.now() - 3 * 365.25 * 86400000).toISOString()}/${new Date().toISOString()}`;
    $('results').replaceChildren();
    state.requestBusy = true;
    $('scanBtn').disabled = true;
    $('scanBtn').textContent = 'جارٍ البحث عن المشاهد...';
    setStatus('جارٍ البحث في فهرس Copernicus عن بيانات Sentinel-1 وSentinel-2...');

    let total = 0;
    const errors = [];
    const jobs = [];
    if ($('layerSentinel2').checked) jobs.push(['sentinel-2-l2a', 'Sentinel-2 متعدد الأطياف', true]);
    if ($('layerSentinel1').checked) jobs.push(['sentinel-1-grd', 'Sentinel-1 راداري', false]);

    try {
      if (!jobs.length) errors.push('لم تختر Sentinel-1 أو Sentinel-2 للبحث في الفهرس.');
      for (const [collection, label, cloud] of jobs) {
        try {
          const count = await searchCollection(collection, label, geometry, dateRange, cloud);
          total += count;
          if (count === 0) addResult(label, 'لم يعثر الفهرس على مشاهد مطابقة ضمن النطاق الزمني المحدد ونصف القطر الحالي.', null);
        } catch (error) {
          errors.push(error.message || `${label}: حدث خطأ غير معروف.`);
        }
      }

      if ($('layerThermal').checked) addResult('Landsat / ASTER الحراري', 'هذه الوحدة لم تُنفّذ كجلب بيانات حرارية في هذا الإصدار؛ لا توجد قراءة حرارية أو نتيجة تحليل هنا.', 'https://earthexplorer.usgs.gov/', 'فتح USGS EarthExplorer');
      if ($('layerMagnetic').checked) addResult('ESA Swarm المغناطيسي', 'مصدر قياسات مغناطيسية فضائية إقليمية؛ لا يستطيع تحديد جسم معدني صغير أو مغارة منفردة.', 'https://vires.services/', 'فتح منصة VirES for Swarm');
      if ($('layerGravity').checked) addResult('GRACE / GRACE-FO', 'بيانات تغيرات الجاذبية والكتلة على مقاييس واسعة؛ ليست مناسبة لتحديد تجويف صغير.', 'https://podaac.jpl.nasa.gov/GRACE', 'فتح NASA PO.DAAC');
      if ($('layerDem').checked) addResult('Copernicus DEM', 'بيانات نموذج ارتفاعات سطحية؛ لا تمثل تصويراً لباطن الأرض. دقة المنتجات تختلف بحسب الإتاحة.', 'https://dataspace.copernicus.eu/', 'فتح Copernicus Data Space');

      if (total === 0 && !errors.length && jobs.length) setStatus('اكتمل البحث ولم تظهر مشاهد مطابقة. جرّب توسيع نصف القطر أو تغيير تاريخ البحث لاحقاً.', 'success');
      else if (errors.length) setStatus(`انتهى البحث مع ملاحظات: ${errors.join(' — ')}`, 'error');
      else if (!jobs.length) {
        setStatus('لم يبدأ البحث: فعّل Sentinel-1 أو Sentinel-2 ثم أعد المحاولة.', 'error');
        addResult('لم يبدأ البحث', 'فعّل Sentinel-1 أو Sentinel-2 ثم أعد المحاولة.', null);
      } else setStatus(`اكتمل البحث: عُثر على ${total} سجل مشهد. هذه بيانات توفر صور وليست كشفاً تحت الأرض.`, 'success');

      if (total > 0) addResult('حدود التفسير', `العمق المستهدف الذي أدخلته: ${depth} م. لا توفر هذه المشاهد الفضائية قياساً مباشراً لهذا العمق؛ يلزم مسح جيوفيزيائي أرضي لتقييم الأهداف المدفونة.`, null);
    } catch (error) {
      setStatus(`تعذر إكمال الفحص: ${error.message || 'خطأ غير معروف'}`, 'error');
    } finally {
      state.requestBusy = false;
      $('scanBtn').disabled = false;
      $('scanBtn').textContent = 'بدء فحص توفر البيانات';
    }
  }

  function bindControls() {
    $('goCoordsBtn').addEventListener('click', () => selectPoint(Number($('latitude').value), Number($('longitude').value)));
    $('applyAreaBtn').addEventListener('click', drawArea);
    $('scanBtn').addEventListener('click', runScan);
    $('showSatelliteBtn').addEventListener('click', openSatellitePreview);
    $('closeSatelliteDialog').addEventListener('click', () => $('satelliteDialog').close());
    $('closeRadarDialog').addEventListener('click', () => $('radarDialog').close());
    $('showRadarOnMapBtn').addEventListener('click', addRadarPreviewToMap);
    $('satelliteDialog').addEventListener('click', (event) => {
      if (event.target === $('satelliteDialog')) $('satelliteDialog').close();
    });
    $('locateBtn').addEventListener('click', () => {
      if (!navigator.geolocation) { setStatus('خدمة تحديد الموقع غير متاحة في هذا المتصفح.', 'error'); return; }
      navigator.geolocation.getCurrentPosition(
        (position) => selectPoint(position.coords.latitude, position.coords.longitude),
        () => setStatus('تعذر الحصول على موقع الجهاز. يمكنك اختيار النقطة يدوياً.', 'error'),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
      );
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    if (!window.L) {
      setStatus('تعذر تحميل مكتبة الخريطة. تحقق من اتصال الإنترنت ثم أعد فتح التطبيق.', 'error');
      return;
    }
    initMap();
    bindControls();
    // نقطة سابقة محفوظة كقيمة افتراضية فقط؛ لا يتم تحديدها تلقائياً حتى يختار المستخدم موقعه.
    $('latitude').value = '34.7168833';
    $('longitude').value = '36.3903194';
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  });
})();
