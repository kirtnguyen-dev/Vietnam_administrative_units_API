const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.resolve(__dirname, '..', 'data', 'dvhc-vn-2026.json');

function loadDatabase() {
  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  const database = JSON.parse(raw);
  return {
    ...database,
    wardsByCode: new Map(database.wards.map((ward) => [ward.code, ward])),
    provincesByCode: new Map(database.provinces.map((province) => [province.code, province])),
  };
}

const db = loadDatabase();

function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=300',
  });
  res.end(body);
}

function notFound(res) {
  sendJson(res, 404, {
    error: 'not_found',
    message: 'Khong tim thay tai nguyen.',
  });
}

function parseLimit(url, fallback = 50, max = 500) {
  const raw = Number(url.searchParams.get('limit') || fallback);
  if (!Number.isFinite(raw) || raw < 1) {
    return fallback;
  }
  return Math.min(Math.floor(raw), max);
}

function filterWards(url) {
  const q = normalize(url.searchParams.get('q'));
  const provinceCode = url.searchParams.get('provinceCode');
  const level = normalize(url.searchParams.get('level'));
  const limit = parseLimit(url);

  const items = db.wards.filter((ward) => {
    if (provinceCode && ward.provinceCode !== provinceCode) {
      return false;
    }
    if (level && normalize(ward.level) !== level) {
      return false;
    }
    if (!q) {
      return true;
    }

    return [
      ward.code,
      ward.name,
      ward.level,
      ward.provinceName,
      ward.note,
    ].some((value) => normalize(value).includes(q));
  });

  return {
    total: items.length,
    limit,
    data: items.slice(0, limit),
  };
}

function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 405, {
      error: 'method_not_allowed',
      message: 'API chi ho tro GET.',
    });
    return;
  }

  if (pathname === '/' || pathname === '/api') {
    sendJson(res, 200, {
      name: 'API don vi hanh chinh cap xa Viet Nam',
      metadata: db.metadata,
      endpoints: [
        '/api/stats',
        '/api/provinces',
        '/api/provinces/:code',
        '/api/provinces/:code/wards',
        '/api/wards',
        '/api/wards/:code',
        '/api/search?q=ha noi&provinceCode=01&level=Phuong&limit=20',
      ],
    });
    return;
  }

  if (pathname === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/stats') {
    sendJson(res, 200, db.metadata);
    return;
  }

  if (pathname === '/api/provinces') {
    sendJson(res, 200, {
      total: db.provinces.length,
      data: db.provinces,
    });
    return;
  }

  const provinceMatch = pathname.match(/^\/api\/provinces\/([^/]+)(?:\/wards)?$/);
  if (provinceMatch) {
    const provinceCode = provinceMatch[1];
    const province = db.provincesByCode.get(provinceCode);
    if (!province) {
      notFound(res);
      return;
    }

    if (pathname.endsWith('/wards')) {
      const wards = db.wards.filter((ward) => ward.provinceCode === provinceCode);
      sendJson(res, 200, {
        province,
        total: wards.length,
        data: wards,
      });
      return;
    }

    sendJson(res, 200, province);
    return;
  }

  if (pathname === '/api/wards' || pathname === '/api/search') {
    sendJson(res, 200, filterWards(url));
    return;
  }

  const wardMatch = pathname.match(/^\/api\/wards\/([^/]+)$/);
  if (wardMatch) {
    const ward = db.wardsByCode.get(wardMatch[1]);
    if (!ward) {
      notFound(res);
      return;
    }
    sendJson(res, 200, ward);
    return;
  }

  notFound(res);
}

const server = http.createServer((req, res) => {
  try {
    route(req, res);
  } catch (error) {
    sendJson(res, 500, {
      error: 'internal_error',
      message: error.message,
    });
  }
});

server.listen(PORT, () => {
  console.log(`DVHC API listening on http://localhost:${PORT}`);
});
