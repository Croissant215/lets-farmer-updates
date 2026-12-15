'use strict';

let latestPayload = null;
let selectedTicker = null;
let activeMarketTab = 'exchange';
let dataMode = 'auto'; // 'auto' | 'local' | 'static'
let staticConfigCache = null;
let staticReleaseCache = { ts: 0, data: null };
let refreshTimer = null;

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtGold(v) {
  return Math.round(Number(v || 0)).toLocaleString('ko-KR') + ' G';
}

function fmtSizeMb(bytes) {
  const n = Number(bytes || 0);
  if (n <= 0) return '';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

function fmtDimLabel(dim) {
  switch (dim) {
    case 'farmerui:homestead': return '농장 월드';
    case 'minecraft:overworld': return '야생';
    case 'minecraft:the_nether': return '네더';
    case 'minecraft:the_end': return '엔드';
    default: return dim || '월드';
  }
}

function fmtRemain(sec) {
  const s = Math.max(0, Number(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return h + '시간 ' + m + '분';
  if (m > 0) return m + '분';
  return s + '초';
}

function renderHeaderAndHero(data) {
  const srv = data.server || {};
  const mp = data.modpack || {};
  const rel = data.release || {};
  const snap = data.snapshot || {};
  const sdata = snap.data || null;

  const online = Boolean(srv.online);
  const dot = document.getElementById('header-status-dot');
  const statusText = document.getElementById('header-status-text');
  if (dot) {
    dot.className = 'status-dot ' + (online ? 'online' : 'offline');
  }
  const pCur = online ? Number(srv.playersOnline || 0) : Number(sdata?.onlineCount || 0);
  const pMax = Number(srv.playersMax || sdata?.maxPlayers || 20);
  if (statusText) {
    statusText.textContent = online ? `온라인 · ${pCur}/${pMax}` : '서버 오프라인';
  }

  const verEl = document.getElementById('nav-pack-ver');
  if (verEl) verEl.textContent = mp.minecraftVersion || '1.21.1';

  const specEl = document.getElementById('hero-spec-meta');
  if (specEl) {
    specEl.textContent = `NeoForge ${mp.minecraftVersion || '1.21.1'} · ${mp.modCount || 67}종 모드 · 전용 런처 ${rel.tag || ('v' + (mp.version || '1.0.27'))}`;
  }

  const dlUrl = rel.downloadUrl || 'https://github.com/Croissant215/lets-farmer-updates/releases/latest';
  const relUrl = rel.releaseUrl || 'https://github.com/Croissant215/lets-farmer-updates/releases';
  for (const id of ['header-download-btn', 'hero-download-btn', 'connect-download-btn']) {
    const a = document.getElementById(id);
    if (a) a.href = dlUrl;
  }
  const relLink = document.getElementById('connect-releases-link');
  if (relLink) relLink.href = relUrl;

  const heroDlLabel = document.getElementById('hero-download-label');
  if (heroDlLabel) {
    const sizeText = fmtSizeMb(rel.sizeBytes);
    heroDlLabel.textContent = `전용 런처 ${rel.tag || ''} 다운로드` + (sizeText ? ` (${sizeText})` : '');
  }
  const exeName = document.getElementById('connect-exe-name');
  if (exeName && rel.fileName) exeName.textContent = rel.fileName;

  const addr = srv.address || 'ninth-unneeded.tun.ply.gg:25565';
  const addrText = document.getElementById('server-address-text');
  const connAddr = document.getElementById('connect-addr');
  if (addrText) addrText.textContent = addr;
  if (connAddr) connAddr.textContent = addr;

  // Floating Telemetry Dock
  const statPlayers = document.getElementById('stat-players');
  const statLatency = document.getElementById('stat-latency');
  if (statPlayers) statPlayers.textContent = `${pCur} / ${pMax}`;
  if (statLatency) {
    statLatency.textContent = online
      ? (srv.latencyMs ? `응답 ${srv.latencyMs}ms · 정상 가동` : '정상 가동 중')
      : '서버 연결 대기 중';
  }

  const statSeason = document.getElementById('stat-season');
  const statDay = document.getElementById('stat-day');
  if (sdata && sdata.season) {
    if (statSeason) statSeason.textContent = `${sdata.season.subLabel || sdata.season.label} · ${sdata.season.weatherLabel || '맑음'}`;
    if (statDay) statDay.textContent = `Day ${sdata.marketDay || 1}`;
  } else {
    if (statSeason) statSeason.textContent = '스냅샷 대기';
    if (statDay) statDay.textContent = 'Day —';
  }

  const statLands = document.getElementById('stat-lands');
  const statEx = document.getElementById('stat-exchange-count');
  const claimed = Number(sdata?.landStats?.totalClaimed || 0);
  const landListings = Array.isArray(sdata?.landListings) ? sdata.landListings.length : 0;
  const exListings = Array.isArray(sdata?.exchangeListings) ? sdata.exchangeListings.length : 0;
  if (statLands) statLands.textContent = `${claimed}청크 · 매물 ${landListings}건`;
  if (statEx) statEx.textContent = `거래소 ${exListings}건 등록`;

  const syncLabel = document.getElementById('snapshot-sync-label');
  if (syncLabel) {
    if (!snap.available) {
      syncLabel.textContent = '스냅샷 파일 대기';
    } else if (snap.ageSec !== null) {
      syncLabel.textContent = snap.ageSec < 5 ? '방금 갱신됨' : `${snap.ageSec}초 전 갱신`;
    }
  }

  const onlineListEl = document.getElementById('online-players-list');
  const onlineBadge = document.getElementById('online-count-badge');
  const players = Array.isArray(sdata?.onlinePlayers) ? sdata.onlinePlayers : [];
  if (onlineBadge) onlineBadge.textContent = `${players.length}명`;
  if (onlineListEl) {
    if (!snap.available) {
      onlineListEl.innerHTML = '<div class="empty-inline">서버를 기동하면 실시간 접속자와 경제가 자동 연동됩니다</div>';
    } else if (players.length === 0) {
      onlineListEl.innerHTML = '<div class="empty-inline">현재 접속 중인 플레이어가 없습니다</div>';
    } else {
      onlineListEl.innerHTML = players.map((p) => (
        `<span class="player-chip">` +
          `<span>${esc(p.name)}</span>` +
          `<span class="player-lv mono">Lv.${Number(p.level || 1)}</span>` +
          `<span class="player-dim">${esc(fmtDimLabel(p.dim))}</span>` +
        `</span>`
      )).join('');
    }
  }
}

function stockChangePct(stock) {
  if (!stock) return 0;
  if (typeof stock.changePct === 'number' && Number.isFinite(stock.changePct)) {
    return stock.changePct;
  }
  const price = Number(stock.price || 0);
  const prev = Number(stock.prevPrice || 0);
  if (prev > 0) return ((price - prev) / prev) * 100;
  return 0;
}

function renderStockChart(stock) {
  const stage = document.getElementById('stock-chart-stage');
  const nameEl = document.getElementById('chart-stock-name');
  const tickerEl = document.getElementById('chart-stock-ticker');
  const sectorEl = document.getElementById('chart-stock-sector');
  const priceEl = document.getElementById('chart-stock-price');
  const deltaEl = document.getElementById('chart-stock-delta');
  if (!stage) return;

  if (!stock) {
    stage.innerHTML = '<div class="empty-box">서버 기동 후 주식 스냅샷이 생성되면 최근 24구간 시세 차트가 표시됩니다</div>';
    return;
  }

  if (nameEl) nameEl.textContent = stock.name || stock.ticker;
  if (tickerEl) tickerEl.textContent = stock.ticker || '';
  if (sectorEl) sectorEl.textContent = `${stock.sector || '농장 주식'} · 최근 24구간 가격 추이`;
  if (priceEl) priceEl.textContent = fmtGold(stock.price);

  const pct = stockChangePct(stock);
  if (deltaEl) {
    deltaEl.textContent = (pct > 0 ? '+' : '') + pct.toFixed(1) + '% vs 직전 구간';
    deltaEl.className = 'mono delta ' + (pct > 0.05 ? 'up' : (pct < -0.05 ? 'down' : ''));
  }

  const history = Array.isArray(stock.history) && stock.history.length > 0 ? stock.history.map(Number) : [Number(stock.price || 0)];
  const minVal = Math.min(...history);
  const maxVal = Math.max(...history);
  const span = Math.max(1, maxVal - minVal);
  const padMin = Math.max(0, minVal - span * 0.14);
  const padMax = maxVal + span * 0.14;
  const padSpan = Math.max(1, padMax - padMin);

  const W = 640;
  const H = 172;
  const padL = 56;
  const padR = 16;
  const padT = 14;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const points = history.map((v, idx) => {
    const x = history.length === 1 ? padL + plotW / 2 : padL + (idx / (history.length - 1)) * plotW;
    const y = padT + (1 - (v - padMin) / padSpan) * plotH;
    return [x, y, v];
  });

  const lineD = points.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt[0].toFixed(1)},${pt[1].toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${points[points.length - 1][0].toFixed(1)},${baseY.toFixed(1)} L${points[0][0].toFixed(1)},${baseY.toFixed(1)} Z`;

  const gridTicks = [0, 0.5, 1].map((t) => {
    const y = padT + t * plotH;
    const val = Math.round(padMax - t * padSpan);
    return (
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(245,240,232,0.07)" stroke-width="1" />` +
      `<text x="${padL - 9}" y="${(y + 4).toFixed(1)}" fill="#7c7469" font-size="11" text-anchor="end" font-family="JetBrains Mono, ui-monospace, monospace">${val.toLocaleString('ko-KR')}</text>`
    );
  }).join('');

  const last = points[points.length - 1];
  const gradId = 'lfAreaGrad';
  stage.innerHTML =
    `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(stock.name)} 가격 차트">` +
      `<defs>` +
        `<linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">` +
          `<stop offset="0%" stop-color="#e0a94f" stop-opacity="0.28" />` +
          `<stop offset="100%" stop-color="#e0a94f" stop-opacity="0.01" />` +
        `</linearGradient>` +
      `</defs>` +
      gridTicks +
      `<path d="${areaD}" fill="url(#${gradId})" />` +
      `<path d="${lineD}" fill="none" stroke="#e0a94f" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round" />` +
      `<line id="chart-hover-line" x1="${last[0].toFixed(1)}" y1="${padT}" x2="${last[0].toFixed(1)}" y2="${baseY}" stroke="rgba(240,190,105,0.42)" stroke-width="1" stroke-dasharray="3 3" opacity="0" />` +
      `<circle id="chart-hover-dot" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4.5" fill="#f0be69" stroke="#0b0a09" stroke-width="2" />` +
    `</svg>` +
    `<div class="chart-tooltip mono" id="chart-tooltip"></div>`;

  const svg = stage.querySelector('svg');
  const tip = stage.querySelector('#chart-tooltip');
  const hLine = stage.querySelector('#chart-hover-line');
  const hDot = stage.querySelector('#chart-hover-dot');
  if (!svg || !tip || !hLine || !hDot) return;

  const updatePoint = (idx) => {
    const pt = points[idx];
    if (!pt) return;
    hLine.setAttribute('x1', pt[0].toFixed(1));
    hLine.setAttribute('x2', pt[0].toFixed(1));
    hLine.setAttribute('opacity', '1');
    hDot.setAttribute('cx', pt[0].toFixed(1));
    hDot.setAttribute('cy', pt[1].toFixed(1));
    const ago = points.length - 1 - idx;
    const label = ago === 0 ? '현재' : `${ago}구간 전`;
    tip.textContent = `${label} · ${fmtGold(pt[2])}`;
    tip.classList.add('visible');
  };

  svg.addEventListener('mousemove', (ev) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const relX = ((ev.clientX - rect.left) / rect.width) * W;
    const ratio = Math.max(0, Math.min(1, (relX - padL) / plotW));
    const idx = Math.round(ratio * (points.length - 1));
    updatePoint(idx);
  });

  svg.addEventListener('mouseleave', () => {
    hLine.setAttribute('opacity', '0');
    hDot.setAttribute('cx', last[0].toFixed(1));
    hDot.setAttribute('cy', last[1].toFixed(1));
    tip.classList.remove('visible');
  });
}

function renderStocksAndRanking(sdata) {
  const tbody = document.getElementById('stocks-tbody');
  const rankBody = document.getElementById('ranking-tbody');
  const newsText = document.getElementById('stock-news-text');
  const nextEl = document.getElementById('stock-next-update');
  const rankCount = document.getElementById('rank-count');

  const stocksObj = sdata?.stocks || null;
  const tickers = Array.isArray(stocksObj?.tickers) ? stocksObj.tickers : [];
  const news = Array.isArray(stocksObj?.news) ? stocksObj.news : [];

  if (nextEl) {
    nextEl.textContent = stocksObj
      ? `다음 시세 갱신 약 ${Number(stocksObj.nextUpdateSec || 0)}초 후`
      : '시세 대기 중';
  }
  if (newsText) {
    if (news.length > 0) {
      const latest = news[0];
      newsText.textContent = `[${latest.time || '최근'}] ${latest.headline || latest.text || ''}`;
    } else {
      newsText.textContent = '서버 스냅샷이 갱신되면 최신 시장 뉴스가 표시됩니다';
    }
  }

  if (tickers.length === 0) {
    renderStockChart(null);
    if (tbody) tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">서버 기동 후 주식 시세가 표시됩니다</td></tr>';
  } else {
    if (!selectedTicker || !tickers.some((t) => t.ticker === selectedTicker)) {
      selectedTicker = tickers[0].ticker;
    }
    const active = tickers.find((t) => t.ticker === selectedTicker) || tickers[0];
    renderStockChart(active);

    if (tbody) {
      tbody.innerHTML = tickers.map((st) => {
        const pct = stockChangePct(st);
        const cls = pct > 0.05 ? 'up' : (pct < -0.05 ? 'down' : '');
        const isSel = st.ticker === selectedTicker;
        return (
          `<tr class="stock-row${isSel ? ' active' : ''}" data-ticker="${esc(st.ticker)}">` +
            `<td><strong>${esc(st.name)}</strong> <span class="mono muted small">${esc(st.ticker)}</span></td>` +
            `<td class="muted small">${esc(st.sector)}</td>` +
            `<td class="num mono">${fmtGold(st.price)}</td>` +
            `<td class="num mono delta ${cls}">${pct > 0 ? '+' : ''}${pct.toFixed(1)}%</td>` +
          `</tr>`
        );
      }).join('');
      tbody.querySelectorAll('.stock-row').forEach((row) => {
        row.addEventListener('click', () => {
          selectedTicker = row.getAttribute('data-ticker');
          renderStocksAndRanking(sdata);
        });
      });
    }
  }

  const ranking = Array.isArray(sdata?.ranking?.entries)
    ? sdata.ranking.entries
    : (Array.isArray(sdata?.ranking) ? sdata.ranking : []);
  const totalRankPlayers = Number(sdata?.ranking?.totalPlayers || ranking.length);
  if (rankCount) rankCount.textContent = `${totalRankPlayers}명`;
  if (rankBody) {
    if (ranking.length === 0) {
      rankBody.innerHTML = '<tr><td colspan="4" class="empty-cell">랭킹 데이터가 아직 없습니다</td></tr>';
    } else {
      rankBody.innerHTML = ranking.slice(0, 20).map((r, idx) => {
        const rankNum = Number(r.rank || (idx + 1));
        const badgeCls = rankNum <= 3 ? ` r${rankNum}` : '';
        return (
          `<tr>` +
            `<td class="num"><span class="rank-badge mono${badgeCls}">${rankNum}</span></td>` +
            `<td><strong>${esc(r.name)}</strong></td>` +
            `<td class="num mono muted">${fmtGold(r.cash)}</td>` +
            `<td class="num mono"><strong>${fmtGold(r.total)}</strong></td>` +
          `</tr>`
        );
      }).join('');
    }
  }
}

function renderMarkets(sdata) {
  const exList = Array.isArray(sdata?.exchangeListings) ? sdata.exchangeListings : [];
  const landList = Array.isArray(sdata?.landListings) ? sdata.landListings : [];

  const exCountEl = document.getElementById('tab-exchange-count');
  const landCountEl = document.getElementById('tab-land-count');
  if (exCountEl) exCountEl.textContent = String(exList.length);
  if (landCountEl) landCountEl.textContent = String(landList.length);

  const query = String(document.getElementById('exchange-search-input')?.value || '').trim().toLowerCase();
  const filtered = query
    ? exList.filter((item) => (
        String(item.name || '').toLowerCase().includes(query) ||
        String(item.seller || '').toLowerCase().includes(query)
      ))
    : exList;

  const exBody = document.getElementById('exchange-tbody');
  if (exBody) {
    if (filtered.length === 0) {
      exBody.innerHTML = `<tr><td colspan="6" class="empty-cell">${query ? '검색 결과가 없습니다' : '현재 등록된 거래소 매물이 없습니다'}</td></tr>`;
    } else {
      exBody.innerHTML = filtered.map((item) => {
        const tags = [];
        if (Number(item.star || 0) > 0) {
          tags.push(`<span class="tier-tag star mono">+${Number(item.star)}강</span>`);
        }
        if (item.potTier && item.potTier !== 'none' && item.potTierLabel) {
          tags.push(`<span class="tier-tag ${esc(item.potTier)}">${esc(item.potTierLabel)}</span>`);
        }
        if (Array.isArray(item.enchants) && item.enchants.length > 0) {
          tags.push(`<span class="muted small">${esc(item.enchants.slice(0, 2).join(', '))}</span>`);
        }
        return (
          `<tr>` +
            `<td><strong>${esc(item.name)}</strong></td>` +
            `<td>${tags.length ? tags.join(' ') : '<span class="muted small">일반</span>'}</td>` +
            `<td class="num mono">${Number(item.count || 1)}</td>` +
            `<td class="num mono"><strong>${fmtGold(item.price)}</strong></td>` +
            `<td class="muted">${esc(item.seller)}</td>` +
            `<td class="num mono muted">${fmtRemain(item.remainSec)}</td>` +
          `</tr>`
        );
      }).join('');
    }
  }

  const landBody = document.getElementById('land-listings-tbody');
  if (landBody) {
    if (landList.length === 0) {
      landBody.innerHTML = '<tr><td colspan="5" class="empty-cell">현재 등록된 농장 땅 매물이 없습니다</td></tr>';
    } else {
      landBody.innerHTML = landList.map((l) => {
        const cx = Number(l.cx);
        const cz = Number(l.cz);
        const bx = cx * 16;
        const bz = cz * 16;
        return (
          `<tr>` +
            `<td class="mono"><strong>(${cx}, ${cz})</strong></td>` +
            `<td class="num mono">${Number(l.dist || 0)} 청크</td>` +
            `<td class="mono muted">X ${bx}~${bx + 15}, Z ${bz}~${bz + 15}</td>` +
            `<td>${esc(l.seller)}</td>` +
            `<td class="num mono"><strong>${fmtGold(l.price)}</strong></td>` +
          `</tr>`
        );
      }).join('');
    }
  }
}

async function loadStaticConfig() {
  if (staticConfigCache) return staticConfigCache;
  const fallback = {
    githubRepo: 'Croissant215/lets-farmer-updates',
    serverAddress: 'ninth-unneeded.tun.ply.gg:25565',
    gistId: 'f88a0eb11af6b309879b4c728b1b3f3c',
    gistOwner: 'Croissant215',
    gistFile: 'farmer-web-snapshot.json',
    modpack: { version: '1.0.27', minecraftVersion: '1.21.1', neoforgeVersion: '21.1.265', modCount: 67 }
  };
  try {
    const res = await fetch('./config.json', { cache: 'no-cache' });
    if (res.ok) {
      staticConfigCache = { ...fallback, ...(await res.json()) };
      return staticConfigCache;
    }
  } catch {}
  staticConfigCache = fallback;
  return fallback;
}

async function fetchStaticRelease(cfg) {
  const now = Date.now();
  if (staticReleaseCache.data && now - staticReleaseCache.ts < 600_000) {
    return staticReleaseCache.data;
  }
  const cacheKey = 'lf_release_cache_v1';
  try {
    const saved = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
    if (saved && saved.data && now - Number(saved.ts || 0) < 600_000) {
      staticReleaseCache = saved;
      return saved.data;
    }
  } catch {}

  const ver = cfg.modpack?.version || '1.0.27';
  const fallback = {
    tag: 'v' + ver,
    version: ver,
    fileName: `LetsFarmer-Launcher-Setup-${ver}.exe`,
    downloadUrl: `https://github.com/${cfg.githubRepo}/releases/latest`,
    releaseUrl: `https://github.com/${cfg.githubRepo}/releases/latest`,
    sizeBytes: 0,
    publishedAt: ''
  };

  try {
    const res = await fetch(`https://api.github.com/repos/${cfg.githubRepo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' }
    });
    if (res.ok) {
      const json = await res.json();
      const tag = String(json.tag_name || fallback.tag);
      const exe = Array.isArray(json.assets)
        ? json.assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.exe'))
        : null;
      const data = {
        tag,
        version: tag.replace(/^v/i, ''),
        fileName: exe ? exe.name : fallback.fileName,
        downloadUrl: exe ? exe.browser_download_url : (json.html_url || fallback.releaseUrl),
        releaseUrl: json.html_url || fallback.releaseUrl,
        sizeBytes: exe ? Number(exe.size || 0) : 0,
        publishedAt: String(json.published_at || '')
      };
      staticReleaseCache = { ts: now, data };
      try { sessionStorage.setItem(cacheKey, JSON.stringify(staticReleaseCache)); } catch {}
      return data;
    }
  } catch {}
  return fallback;
}

async function fetchStaticMcStatus(cfg) {
  const base = {
    online: false,
    playersOnline: 0,
    playersMax: 20,
    latencyMs: null,
    motd: '',
    address: cfg.serverAddress
  };
  try {
    const res = await fetch(`https://api.mcsrvstat.us/3/${encodeURIComponent(cfg.serverAddress)}`, { cache: 'no-store' });
    if (!res.ok) return base;
    const json = await res.json();
    const online = Boolean(json && json.online);
    return {
      online,
      playersOnline: Number(json?.players?.online ?? 0),
      playersMax: Number(json?.players?.max ?? 20),
      latencyMs: null,
      motd: Array.isArray(json?.motd?.clean) ? json.motd.clean.join(' ').trim() : '',
      address: cfg.serverAddress
    };
  } catch {
    return base;
  }
}

async function fetchStaticGistSnapshot(cfg) {
  const empty = { available: false, stale: true, ageSec: null, data: null };
  if (!cfg.gistId || !cfg.gistOwner) return empty;
  const bucket = Math.floor(Date.now() / 30_000);
  const rawUrl = `https://gist.githubusercontent.com/${encodeURIComponent(cfg.gistOwner)}/${encodeURIComponent(cfg.gistId)}/raw/${encodeURIComponent(cfg.gistFile || 'farmer-web-snapshot.json')}?t=${bucket}`;
  try {
    const res = await fetch(rawUrl, { cache: 'no-store' });
    if (!res.ok) return empty;
    const raw = (await res.text()).replace(/^\uFEFF/, '').trim();
    if (!raw) return empty;
    const data = JSON.parse(raw);
    if (!data || data.waiting || !Number(data.generatedAtMs || 0)) return empty;
    const ageSec = Math.max(0, Math.floor((Date.now() - Number(data.generatedAtMs)) / 1000));
    return { available: true, stale: ageSec > 180, ageSec, data };
  } catch {
    return empty;
  }
}

async function fetchStaticPayload() {
  const cfg = await loadStaticConfig();
  const [server, release, snapshot] = await Promise.all([
    fetchStaticMcStatus(cfg),
    fetchStaticRelease(cfg),
    fetchStaticGistSnapshot(cfg)
  ]);
  return {
    nowMs: Date.now(),
    server,
    modpack: cfg.modpack || { version: '1.0.27', minecraftVersion: '1.21.1', neoforgeVersion: '21.1.265', modCount: 67 },
    release,
    snapshot
  };
}

function scheduleRefresh(ms) {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(fetchLiveState, ms);
}

async function fetchLiveState() {
  try {
    let data = null;
    if (dataMode === 'auto' || dataMode === 'local') {
      try {
        const res = await fetch('./api/live', { cache: 'no-store' });
        const ct = String(res.headers.get('content-type') || '');
        if (res.ok && ct.includes('application/json')) {
          data = await res.json();
          if (dataMode !== 'local') {
            dataMode = 'local';
            scheduleRefresh(15_000);
          }
        } else if (dataMode === 'auto') {
          dataMode = 'static';
          scheduleRefresh(60_000);
        }
      } catch {
        if (dataMode === 'auto') {
          dataMode = 'static';
          scheduleRefresh(60_000);
        }
      }
    }
    if (!data && dataMode === 'static') {
      data = await fetchStaticPayload();
    }
    if (!data) return;
    latestPayload = data;
    renderHeaderAndHero(data);
    renderStocksAndRanking(data.snapshot?.data || null);
    renderMarkets(data.snapshot?.data || null);
  } catch {}
}

function initVisualCraft() {
  // Sticky transparent -> frosted glass header on scroll
  const header = document.getElementById('site-header');
  if (header) {
    const syncScroll = () => {
      header.classList.toggle('scrolled', window.scrollY > 36);
    };
    syncScroll();
    window.addEventListener('scroll', syncScroll, { passive: true });
  }

  // Subtle champagne spotlight tracking on cards
  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!prefersReduced) {
    document.querySelectorAll('.spotlight-card').forEach((card) => {
      card.addEventListener('mousemove', (ev) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${ev.clientX - rect.left}px`);
        card.style.setProperty('--my', `${ev.clientY - rect.top}px`);
      });
    });
  }

  // Staggered scroll reveal
  const revealNodes = Array.from(document.querySelectorAll('[data-reveal]'));
  if (prefersReduced || !('IntersectionObserver' in window)) {
    revealNodes.forEach((n) => n.classList.add('is-visible'));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      let delayIdx = 0;
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        el.style.transitionDelay = `${Math.min(delayIdx * 65, 240)}ms`;
        el.classList.add('is-visible');
        observer.unobserve(el);
        delayIdx++;
      });
    },
    { threshold: 0.08, rootMargin: '0px 0px -32px 0px' }
  );
  revealNodes.forEach((n) => observer.observe(n));
}

function initInteractions() {
  const copyBtn = document.getElementById('copy-addr-btn');
  const copyTag = document.getElementById('copy-addr-tag');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const addr = document.getElementById('server-address-text')?.textContent || 'ninth-unneeded.tun.ply.gg:25565';
      try {
        await navigator.clipboard.writeText(addr);
        if (copyTag) copyTag.textContent = '복사됨';
        setTimeout(() => { if (copyTag) copyTag.textContent = '복사'; }, 1800);
      } catch {
        if (copyTag) copyTag.textContent = '선택 복사';
      }
    });
  }

  const refreshBtn = document.getElementById('manual-refresh-btn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => fetchLiveState());
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeMarketTab = btn.getAttribute('data-market-tab') || 'exchange';
      document.querySelectorAll('.tab-btn').forEach((b) => {
        const active = b.getAttribute('data-market-tab') === activeMarketTab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      document.getElementById('market-exchange-panel')?.classList.toggle('hidden', activeMarketTab !== 'exchange');
      document.getElementById('market-land-panel')?.classList.toggle('hidden', activeMarketTab !== 'land');
    });
  });

  const searchInput = document.getElementById('exchange-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      if (latestPayload) renderMarkets(latestPayload.snapshot?.data || null);
    });
  }
}

initVisualCraft();
initInteractions();
fetchLiveState();
