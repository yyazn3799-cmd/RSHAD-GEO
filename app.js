'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const state = { map: null, marker: null, circle: null, imagery: null, streets: null, point: null, radius: 25, requestBusy: false, previewMap: null, previewMarker: null, previewCircle: null, previewImagery: null };
  const STAC_URL = 'https://stac.dataspace.copernicus.eu/v1/search';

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
    if (href) {
      const link = document.createElement('a');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = label;
      item.append(link);
    }
    $('results').append(item);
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
    const response = await fetch(STAC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/geo+json' },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`${label}: تعذر الوصول إلى فهرس البيانات (HTTP ${response.status})`);
    const data = await response.json();
    const features = Array.isArray(data.features) ? data.features : [];
    features.forEach((feature) => {
      const props = feature.properties || {};
      const date = props.datetime ? new Date(props.datetime).toLocaleString('ar') : 'التاريخ غير متاح';
      const cloud = Number.isFinite(props['eo:cloud_cover']) ? ` | الغطاء السحابي: ${Math.round(props['eo:cloud_cover'])}%` : '';
      const platform = props.platform || props.constellation || 'غير محدد';
      const description = `المصدر: ${label} | المنصة: ${platform} | التاريخ: ${date}${cloud}. هذا سجل مشهد متاح، وليس نتيجة كشف تحت الأرض.`;
      addResult(feature.id || 'مشهد فضائي', description, feature.links?.find((link) => link.rel === 'self')?.href || feature.links?.find((link) => link.rel === 'about')?.href);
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
    drawArea();
    const radius = state.radius;
    const geometry = circlePolygon(state.point.lat, state.point.lng, radius);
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
    if (total === 0 && !errors.length) setStatus('اكتمل البحث ولم تظهر مشاهد مطابقة. جرّب توسيع نصف القطر أو تغيير تاريخ البحث لاحقاً.', 'success');
    else if (errors.length) setStatus(`انتهى البحث مع ملاحظات: ${errors.join(' — ')}`, 'error');
    else setStatus(`اكتمل البحث: عُثر على ${total} سجل مشهد. هذه بيانات توفر صور وليست كشفاً تحت الأرض.`, 'success');
    if (total > 0) addResult('حدود التفسير', `العمق المستهدف الذي أدخلته: ${depth} م. لا توفر هذه المشاهد الفضائية قياساً مباشراً لهذا العمق؛ يلزم مسح جيوفيزيائي أرضي لتقييم الأهداف المدفونة.`, null);
    if (!total && !errors.length && !jobs.length) addResult('لم يبدأ البحث', 'فعّل Sentinel-1 أو Sentinel-2 ثم أعد المحاولة.', null);
    state.requestBusy = false;
    $('scanBtn').disabled = false;
    $('scanBtn').textContent = 'بدء فحص توفر البيانات';
  }

  function bindControls() {
    $('goCoordsBtn').addEventListener('click', () => selectPoint(Number($('latitude').value), Number($('longitude').value)));
    $('applyAreaBtn').addEventListener('click', drawArea);
    $('scanBtn').addEventListener('click', runScan);
    $('showSatelliteBtn').addEventListener('click', openSatellitePreview);
    $('closeSatelliteDialog').addEventListener('click', () => $('satelliteDialog').close());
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
