#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
fetch_map.py
============
Mavişehir Pamukkale Sitesi (Karşıyaka / İzmir) ve çevresi için
OpenStreetMap verisini Overpass API üzerinden çekip, tarayıcıda çalışan
3B açık dünya motoru (Three.js) için metre cinsinden yerel Kartezyen
koordinatlara dönüştürerek `public/data/mavisehir_map.json` üretir.

Hedef Bounding Box (S, W, N, E):
    38.4732, 27.0725, 38.4782, 27.0815

Sınırlar:
    Kuzey : Aziz Nesin Bulvarı
    Batı  : Hasan Tahsin Uzer Caddesi
    Güney : Opera Caddesi

Projeksiyon
-----------
Merkez nokta (lat0, lon0) = (38.4757, 27.0770)
    x = (lon - lon0) * 111320 * cos(lat0)
    z = -(lat - lat0) * 111320

Not: z ekseni NEGATİF'tir (kuzey = -Z), böylece Three.js'te standart
kamera yönelimiyle (varsayılan -Z ileri) doğrudan uyumlu olur.

Kullanım
--------
    python fetch_map.py            # önbellek varsa kullanır
    python fetch_map.py --force    # önbelleği yok sayar, yeniden çeker
    python fetch_map.py --no-cache # hiç önbellek kullanmaz/yazmaz
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import random
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

# --------------------------------------------------------------------------
# Yapılandırma
# --------------------------------------------------------------------------

#: Kullanıcının verdiği hedef bbox (varsayılan)
BBOX = {
    "south": 38.4732,
    "west": 27.0725,
    "north": 38.4782,
    "east": 27.0815,
}

#: Kullanıcının verdiği projeksiyon merkezi (varsayılan)
CENTER = (38.4757, 27.0770)

M_PER_DEG_LAT = 111320.0
M_PER_DEG_LON = 111320.0 * math.cos(math.radians(CENTER[0]))

#: Overpass, bbox'ı kesen yolları/ilişkileri TAM olarak döndürdüğü için
#: geometri bbox dışına taşabilir; her şey bu dikdörtgene kırpılır.
CLIP_MARGIN = 2.0  # metre

#: Birincil uç nokta (kullanıcı isteği). Bu makineden erişilemezse
#: aşağıdaki aynalar sırayla denenir.
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.osm.ch/api/interpreter",
]

USER_AGENT = "mavisehir-3d/1.0 (Three.js open-world demo; contact: local)"

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_JSON = os.path.join(HERE, "public", "data", "mavisehir_map.json")
CACHE_RAW = os.path.join(HERE, "data", "raw_osm.json")
VARIANT = "bbox"


def apply_config(south: float, west: float, north: float, east: float,
                 center: tuple[float, float] | None, variant: str) -> None:
    """BBox / merkez / çıktı yollarını çalışma zamanında ayarlar."""
    global BBOX, CENTER, M_PER_DEG_LON, XMIN, ZMIN, XMAX, ZMAX
    global OUT_JSON, CACHE_RAW, VARIANT

    BBOX = {"south": south, "west": west, "north": north, "east": east}
    if center is None:
        center = ((south + north) / 2.0, (west + east) / 2.0)
    CENTER = (round(center[0], 6), round(center[1], 6))
    M_PER_DEG_LON = M_PER_DEG_LAT * math.cos(math.radians(CENTER[0]))

    XMIN, ZMIN, XMAX, ZMAX = bbox_local_bounds()

    VARIANT = variant
    OUT_JSON = os.path.join(HERE, "public", "data",
                            f"mavisehir_map{'' if variant == 'bbox' else '_' + variant}.json")
    CACHE_RAW = os.path.join(HERE, "data",
                             f"raw_osm{'' if variant == 'bbox' else '_' + variant}.json")

#: Yol genişlikleri / sınıfları (kullanıcı spesifikasyonu)
ROAD_SPEC = {
    "motorway": (14.0, "bulvar"),
    "motorway_link": (14.0, "bulvar"),
    "trunk": (14.0, "bulvar"),
    "trunk_link": (14.0, "bulvar"),
    "primary": (14.0, "bulvar"),
    "primary_link": (14.0, "bulvar"),
    "secondary": (14.0, "bulvar"),
    "secondary_link": (14.0, "bulvar"),
    "tertiary": (14.0, "bulvar"),
    "tertiary_link": (14.0, "bulvar"),
    "residential": (7.0, "site"),
    "residential_link": (7.0, "site"),
    "unclassified": (7.0, "site"),
    "living_street": (7.0, "site"),
    "service": (7.0, "site"),
    "track": (7.0, "site"),
    "pedestrian": (3.0, "yaya"),
    "footway": (3.0, "yaya"),
    "path": (3.0, "yaya"),
    "cycleway": (3.0, "yaya"),
    "steps": (3.0, "yaya"),
    "bridleway": (3.0, "yaya"),
}

DEFAULT_ROAD = (7.0, "site")

#: Sınıflandırma eşikleri (m^2 / kat)
HIGHRISE_LEVELS = 8          # kat >= 8  -> yüksek blok
HIGHRISE_HEIGHT = (44.0, 52.0)   # ~14-16 kat
VILLA_AREA_MAX = 420.0       # küçük tabanlı yapı
VILLA_LEVELS_MAX = 3
VILLA_HEIGHT = (8.0, 10.0)   # 2-3 kat + kırma çatı
BIG_BLOCK_AREA = 3000.0      # AVM / spor salonu / inşaat -> alçak geniş blok
FLOOR_HEIGHT = 3.1

#: AVM / alçak geniş ticari yapı etiketleri
LOWRISE_TAGS = {"commercial", "retail", "supermarket", "industrial",
                "warehouse", "construction", "hotel", "office"}


# --------------------------------------------------------------------------
# Geometri yardımcıları
# --------------------------------------------------------------------------

def project(lat: float, lon: float) -> tuple[float, float]:
    """(lat, lon) -> yerel metre cinsinden (x, z). Kuzey = -Z."""
    x = (lon - CENTER[1]) * M_PER_DEG_LON
    z = -(lat - CENTER[0]) * M_PER_DEG_LAT
    return (round(x, 3), round(z, 3))


def bbox_local_bounds() -> tuple[float, float, float, float]:
    """Yerel metre cinsinden (xmin, zmin, xmax, zmax)."""
    x_w = (BBOX["west"] - CENTER[1]) * M_PER_DEG_LON
    x_e = (BBOX["east"] - CENTER[1]) * M_PER_DEG_LON
    z_n = -(BBOX["north"] - CENTER[0]) * M_PER_DEG_LAT
    z_s = -(BBOX["south"] - CENTER[0]) * M_PER_DEG_LAT
    return (min(x_w, x_e), min(z_n, z_s), max(x_w, x_e), max(z_n, z_s))


XMIN, ZMIN, XMAX, ZMAX = bbox_local_bounds()


def shoelace_area(ring: list[list[float]]) -> float:
    """Kapalı poligon halkasının mutlak alanı (m^2)."""
    if len(ring) < 3:
        return 0.0
    total = 0.0
    n = len(ring)
    for i in range(n):
        x1, z1 = ring[i][0], ring[i][1]
        x2, z2 = ring[(i + 1) % n][0], ring[(i + 1) % n][1]
        total += x1 * z2 - x2 * z1
    return abs(total) * 0.5


def polygon_centroid(ring: list[list[float]]) -> tuple[float, float]:
    if not ring:
        return (0.0, 0.0)
    a = 0.0
    cx = 0.0
    cz = 0.0
    n = len(ring)
    for i in range(n):
        x1, z1 = ring[i][0], ring[i][1]
        x2, z2 = ring[(i + 1) % n][0], ring[(i + 1) % n][1]
        cross = x1 * z2 - x2 * z1
        a += cross
        cx += (x1 + x2) * cross
        cz += (z1 + z2) * cross
    if abs(a) < 1e-6:
        return (round(sum(p[0] for p in ring) / n, 3),
                round(sum(p[1] for p in ring) / n, 3))
    a *= 0.5
    return (round(cx / (6.0 * a), 3), round(cz / (6.0 * a), 3))


def _close(a, b, eps: float = 0.25) -> bool:
    return abs(a[0] - b[0]) <= eps and abs(a[1] - b[1]) <= eps


def dedupe_ring(ring: list[list[float]]) -> list[list[float]]:
    out: list[list[float]] = []
    for p in ring:
        if not out or not _close(out[-1], p, 0.05):
            out.append(p)
    while len(out) > 3 and _close(out[0], out[-1], 0.05):
        out.pop()
    return out


def stitch_rings(segments: list[list[list[float]]]) -> list[list[list[float]]]:
    """Multipolygon açık parçalarını kapalı halkalara diker."""
    remaining = [list(s) for s in segments if len(s) >= 2]
    rings: list[list[list[float]]] = []
    while remaining:
        cur = remaining.pop(0)
        changed = True
        while changed:
            changed = False
            for i, seg in enumerate(remaining):
                if _close(cur[-1], seg[0]):
                    cur = cur + seg[1:]
                elif _close(cur[-1], seg[-1]):
                    cur = cur + list(reversed(seg))[1:]
                elif _close(cur[0], seg[-1]):
                    cur = seg[:-1] + cur
                elif _close(cur[0], seg[0]):
                    cur = list(reversed(seg))[:-1] + cur
                else:
                    continue
                remaining.pop(i)
                changed = True
                break
        cur = dedupe_ring(cur)
        if len(cur) >= 3:
            rings.append(cur)
    return rings


# --------------------------------------------------------------------------
# BBox kırpma (Sutherland–Hodgman)
# --------------------------------------------------------------------------

def clip_ring(ring: list[list[float]],
              margin: float = CLIP_MARGIN) -> list[list[float]] | None:
    """Halkayı bbox dikdörtgenine kırpar. Tamamen dışarıdaysa None."""
    xmin, zmin = XMIN - margin, ZMIN - margin
    xmax, zmax = XMAX + margin, ZMAX + margin

    def clip_edge(pts, inside, intersect):
        out: list[list[float]] = []
        if not pts:
            return out
        prev = pts[-1]
        prev_in = inside(prev)
        for cur in pts:
            cur_in = inside(cur)
            if cur_in:
                if not prev_in:
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif prev_in:
                out.append(intersect(prev, cur))
            prev, prev_in = cur, cur_in
        return out

    def ix_vertical(p1, p2, x):
        t = (x - p1[0]) / (p2[0] - p1[0]) if abs(p2[0] - p1[0]) > 1e-12 else 0.0
        return [x, p1[1] + t * (p2[1] - p1[1])]

    def ix_horizontal(p1, p2, z):
        t = (z - p1[1]) / (p2[1] - p1[1]) if abs(p2[1] - p1[1]) > 1e-12 else 0.0
        return [p1[0] + t * (p2[0] - p1[0]), z]

    pts = list(ring)
    pts = clip_edge(pts, lambda p: p[0] >= xmin, lambda a, b: ix_vertical(a, b, xmin))
    pts = clip_edge(pts, lambda p: p[0] <= xmax, lambda a, b: ix_vertical(a, b, xmax))
    pts = clip_edge(pts, lambda p: p[1] >= zmin, lambda a, b: ix_horizontal(a, b, zmin))
    pts = clip_edge(pts, lambda p: p[1] <= zmax, lambda a, b: ix_horizontal(a, b, zmax))

    pts = [[round(p[0], 3), round(p[1], 3)] for p in pts]
    pts = dedupe_ring(pts)
    return pts if len(pts) >= 3 else None


def point_in_bbox(x: float, z: float, margin: float = CLIP_MARGIN) -> bool:
    return (XMIN - margin <= x <= XMAX + margin
            and ZMIN - margin <= z <= ZMAX + margin)


def clip_line(line: list[list[float]],
              margin: float = CLIP_MARGIN) -> list[list[list[float]]]:
    """Çizgiyi bbox içinde kalan parçalara böler (birden çok run dönebilir)."""
    runs: list[list[list[float]]] = []
    cur: list[list[float]] = []
    for p in line:
        if point_in_bbox(p[0], p[1], margin):
            cur.append(p)
        elif cur:
            if len(cur) >= 2:
                runs.append(cur)
            cur = []
    if len(cur) >= 2:
        runs.append(cur)
    return runs


# --------------------------------------------------------------------------
# Deterministik yardımcılar
# --------------------------------------------------------------------------

def deterministic_rng(seed_key: str) -> random.Random:
    h = int(hashlib.md5(seed_key.encode("utf-8")).hexdigest()[:12], 16)
    return random.Random(h)


def parse_float(value, default=None):
    if value is None:
        return default
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value).replace(",", ".").strip())
    except (TypeError, ValueError):
        return default


# --------------------------------------------------------------------------
# Overpass sorgusu
# --------------------------------------------------------------------------

def build_query() -> str:
    b = "{s},{w},{n},{e}".format(
        s=BBOX["south"], w=BBOX["west"], n=BBOX["north"], e=BBOX["east"]
    )
    return f"""
[out:json][timeout:180];
(
  way["building"]({b});
  relation["building"]({b});
  way["highway"]({b});
  way["leisure"="park"]({b});
  relation["leisure"="park"]({b});
  way["leisure"="garden"]({b});
  way["landuse"="grass"]({b});
  relation["landuse"="grass"]({b});
  way["landuse"="recreation_ground"]({b});
  way["leisure"="pitch"]({b});
  way["natural"="water"]({b});
  way["leisure"="swimming_pool"]({b});
  node["natural"="tree"]({b});
  node["amenity"]({b});
  way["amenity"]({b});
  node["shop"]({b});
  way["shop"]({b});
  node["tourism"]({b});
);
out geom;
""".strip()


def fetch_overpass(force: bool = False, use_cache: bool = True) -> dict:
    if use_cache and not force and os.path.exists(CACHE_RAW):
        try:
            with open(CACHE_RAW, "r", encoding="utf-8") as fh:
                cached = json.load(fh)
            if cached.get("elements"):
                print(f"[i] Önbellek kullanılıyor: {CACHE_RAW}")
                return cached
        except (OSError, ValueError):
            pass

    query = build_query()
    last_err = None

    for endpoint in OVERPASS_ENDPOINTS:
        for attempt in range(1, 4):
            print(f"[>] {endpoint}  (deneme {attempt}/3)")
            try:
                payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
                req = urllib.request.Request(
                    endpoint,
                    data=payload,
                    headers={
                        "User-Agent": USER_AGENT,
                        "Content-Type": "application/x-www-form-urlencoded",
                        "Accept": "application/json",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=240) as resp:
                    raw = resp.read().decode("utf-8", "replace")

                if not raw.lstrip().startswith("{"):
                    snippet = " ".join(raw.split())[:180]
                    raise ValueError(f"JSON olmayan yanıt: {snippet}")

                data = json.loads(raw)
                elements = data.get("elements") or []
                if not elements:
                    raise ValueError("Yanıt boş (0 element)")

                print(f"[+] Başarılı: {len(elements)} ham OSM elementi "
                      f"({endpoint})")
                if use_cache:
                    os.makedirs(os.path.dirname(CACHE_RAW), exist_ok=True)
                    with open(CACHE_RAW, "w", encoding="utf-8") as fh:
                        json.dump(data, fh, ensure_ascii=False)
                return data

            except (urllib.error.URLError, urllib.error.HTTPError,
                    ValueError, OSError, json.JSONDecodeError) as exc:
                last_err = exc
                print(f"[!] Hata: {type(exc).__name__}: {str(exc)[:160]}")
                if attempt < 3:
                    time.sleep(1.5 * attempt)

    raise SystemExit(
        "Overpass API'den veri alınamadı. Son hata: "
        f"{type(last_err).__name__}: {last_err}"
    )


# --------------------------------------------------------------------------
# Ortak: element -> halkalar
# --------------------------------------------------------------------------

def way_ring(element: dict) -> list[list[float]] | None:
    geom = element.get("geometry")
    if not geom or len(geom) < 2:
        return None
    ring = [list(project(pt["lat"], pt["lon"])) for pt in geom]
    ring = dedupe_ring(ring)
    return ring if len(ring) >= 3 else None


def relation_rings(element: dict) -> list[list[list[float]]]:
    outers: list[list[list[float]]] = []
    for member in element.get("members", []):
        if member.get("type") != "way":
            continue
        if member.get("role") not in ("outer", ""):
            continue
        geom = member.get("geometry")
        if not geom or len(geom) < 2:
            continue
        outers.append([list(project(pt["lat"], pt["lon"])) for pt in geom])
    return stitch_rings(outers)


def element_rings(element: dict) -> list[list[list[float]]]:
    t = element.get("type")
    if t == "way":
        r = way_ring(element)
        return [r] if r else []
    if t == "relation":
        return relation_rings(element)
    return []


# --------------------------------------------------------------------------
# İşleme: binalar
# --------------------------------------------------------------------------

def parse_levels(tags: dict) -> float | None:
    lv = parse_float(tags.get("building:levels"))
    if lv is not None and lv > 0:
        return lv
    h = parse_float(tags.get("height"))
    if h is not None and h > 0:
        return max(1.0, h / FLOOR_HEIGHT)
    return None


def classify_building(tags: dict, area: float, levels: float | None,
                      seed: str) -> tuple[str, float, str]:
    """('highrise'|'villa'|'lowrise'|'mid', yükseklik_m, çatı) döndürür.

    Öncelik sırası:
      1. Açık `building:levels >= 8`  -> highrise (14-16 kat, 44-52 m)
      2. AVM / spor salonu / inşaat gibi geniş alçak yapılar -> lowrise
      3. Küçük taban + (kat yok veya <= 3) -> villa (8-10 m, kırma çatı)
      4. Kalanlar -> mid (ara yoğunluk blok)
    """
    rng = deterministic_rng(seed)
    btag = tags.get("building") or ""

    # 1) Açıkça yüksek blok
    if levels is not None and levels >= HIGHRISE_LEVELS:
        h = max(HIGHRISE_HEIGHT[0], min(HIGHRISE_HEIGHT[1], levels * FLOOR_HEIGHT))
        return ("highrise", round(h, 2), "flat")

    # 2) Geniş alçak ticari/kamusal yapı
    if btag in LOWRISE_TAGS or area > BIG_BLOCK_AREA:
        if levels is not None:
            h = levels * FLOOR_HEIGHT + 0.6
        else:
            h = rng.uniform(11.0, 18.0)
        return ("lowrise", round(max(6.0, min(22.0, h)), 2), "flat")

    # 2b) Kamusal yapılar (okul / spor salonu) — kat bilgisi varsa ona uy
    if btag in ("school", "university", "college", "kindergarten",
                "hospital", "civic", "public"):
        if levels is not None:
            h = levels * FLOOR_HEIGHT + 1.2
        else:
            h = rng.uniform(9.5, 14.0)
        roof = "gabled" if area < 1200 else "flat"
        return ("mid", round(max(5.0, min(26.0, h)), 2), roof)

    # 3) Villa
    if area <= VILLA_AREA_MAX and (levels is None or levels <= VILLA_LEVELS_MAX):
        h = rng.uniform(*VILLA_HEIGHT)
        if levels is not None:
            h = max(VILLA_HEIGHT[0], min(VILLA_HEIGHT[1],
                                         levels * FLOOR_HEIGHT + 1.8))
        return ("villa", round(h, 2), "gabled")

    # 4) Ara yoğunluk
    if levels is not None:
        h = levels * FLOOR_HEIGHT + (0.6 if area > 380 else 1.4)
        h = max(8.0, min(30.0, h))
        roof = "gabled" if (area < 380 and levels <= 4) else "flat"
    else:
        # taban alanından kestirim: ~2.8-6 kat
        h = max(11.0, min(21.0, math.sqrt(max(area, 1.0)) * 0.58))
        roof = "gabled" if area < 380 else "flat"
    return ("mid", round(h, 2), roof)


def zone_of(x: float, z: float) -> str:
    """Merkezdeki villa adası mı, kenar mı?"""
    cx = (XMIN + XMAX) / 2.0
    cz = (ZMIN + ZMAX) / 2.0
    hx = (XMAX - XMIN) / 2.0 * 0.55
    hz = (ZMAX - ZMIN) / 2.0 * 0.55
    return "core" if (abs(x - cx) <= hx and abs(z - cz) <= hz) else "edge"


def process_buildings(elements: list[dict]) -> list[dict]:
    buildings: list[dict] = []

    for el in elements:
        tags = el.get("tags") or {}
        if "building" not in tags:
            continue

        for raw_ring in element_rings(el):
            ring = raw_ring
            area = shoelace_area(ring)
            if area < 25.0:
                continue

            levels = parse_levels(tags)
            seed = f"{el.get('type')}/{el.get('id')}/{len(buildings)}"
            kind, height, roof = classify_building(tags, area, levels, seed)

            # bbox'a kırp; kırpılmış alan sınıflandırmayı bozmasın diye
            # sınıflandırma tam geometri üzerinden yapıldı
            clipped = clip_ring(ring)
            if clipped is None or shoelace_area(clipped) < 25.0:
                continue

            center = polygon_centroid(clipped)
            max_dim = max(
                max(p[0] for p in clipped) - min(p[0] for p in clipped),
                max(p[1] for p in clipped) - min(p[1] for p in clipped),
            )
            name = tags.get("name") or tags.get("addr:housename")

            buildings.append({
                "id": f"{el.get('type')}/{el.get('id')}/{len(buildings)}",
                "osm_id": el.get("id"),
                "osm_type": el.get("type"),
                "kind": kind,
                "zone": zone_of(center[0], center[1]),
                "name": name,
                "footprint": clipped,
                "center": [center[0], center[1]],
                "area_m2": round(area, 1),
                "visible_area_m2": round(shoelace_area(clipped), 1),
                "levels": round(levels, 1) if levels else None,
                "height": height,
                "min_height": parse_float(tags.get("min_height"), 0.0) or 0.0,
                "roof": roof,
                "max_dimension": round(max_dim, 2),
                "tags": {k: v for k, v in tags.items()
                         if k in ("building", "building:levels", "height",
                                  "roof:shape", "roof:colour",
                                  "building:colour", "addr:street",
                                  "addr:housenumber", "name", "operator")},
            })

    return buildings


#: Site adı sonundaki blok numarasını ayıklamak için
def promote_site_towers(buildings: list[dict], min_members: int = 3,
                        min_area: float = 550.0) -> int:
    """Aynı siteye ait blok grubunu bütün olarak 'highrise' yapar.

    OSM'de bir sitenin (ör. 'Pamukkale 3', 'Pamukkale 07') yalnızca birkaç
    bloğunda `building:levels` etiketi bulunur. Bu fonksiyon blokları site
    adı köküne göre gruplar; grup yeterince büyük ve bloklar yeterince geniş
    ise, kat etiketi olmayan kardeşleri de kule sayar. Böylece bir sitenin
    yarısı villa/ara blok olarak yanlış sınıflanmaz.

    Döndürür: yükseltilen bina sayısı.
    """
    import re as _re

    groups: dict[str, list[dict]] = {}
    for b in buildings:
        name = (b.get("name") or "").strip()
        if not name:
            continue
        # 'Pamukkale 07' -> 'pamukkale' ; 'Selçuk 2' -> 'selçuk'
        root = _re.sub(r"[\s\-_]*(no\.?\s*)?\d+[a-z]?$", "", name,
                       flags=_re.IGNORECASE).strip().lower()
        if not root or root == name.lower() and not _re.search(r"\d", name):
            # numarasız isimler tek başına grup oluşturmaz
            root = name.lower()
        groups.setdefault(root, []).append(b)

    promoted = 0
    for root, members in groups.items():
        if len(members) < min_members:
            continue
        areas = sorted(m["area_m2"] for m in members)
        median_area = areas[len(areas) // 2]
        if median_area < min_area:
            continue
        has_explicit_tower = any(
            (m.get("levels") or 0) >= HIGHRISE_LEVELS for m in members
        )
        if not has_explicit_tower:
            continue

        # grubun referans kat sayısı: açık etiketlerin medyanı
        lvls = sorted(m["levels"] for m in members if m.get("levels"))
        ref_levels = lvls[len(lvls) // 2] if lvls else 14.0
        ref_levels = max(14.0, min(16.0, ref_levels))

        for m in members:
            needs_fix = (
                m["kind"] != "highrise"
                or not (HIGHRISE_HEIGHT[0] <= m["height"] <= HIGHRISE_HEIGHT[1])
            )
            if not needs_fix:
                continue
            rng = deterministic_rng(f"site/{root}/{m['id']}")
            target = ref_levels if m.get("levels") else round(
                rng.uniform(14.0, 16.0), 1)
            m["kind"] = "highrise"
            m["levels"] = float(target)
            m["height"] = round(max(HIGHRISE_HEIGHT[0], min(
                HIGHRISE_HEIGHT[1], target * FLOOR_HEIGHT)), 2)
            m["roof"] = "flat"
            m["site_group"] = root
            m["classification_note"] = (
                f"site grubu '{root}' ({len(members)} blok) — kule")
            promoted += 1

    return promoted


# --------------------------------------------------------------------------
# İşleme: yollar
# --------------------------------------------------------------------------

def process_roads(elements: list[dict]) -> list[dict]:
    roads: list[dict] = []

    for el in elements:
        tags = el.get("tags") or {}
        hw = tags.get("highway")
        if not hw or el.get("type") != "way":
            continue
        geom = el.get("geometry")
        if not geom or len(geom) < 2:
            continue

        width, road_class = ROAD_SPEC.get(hw, DEFAULT_ROAD)
        line = [list(project(pt["lat"], pt["lon"])) for pt in geom]
        line = [p for i, p in enumerate(line)
                if i == 0 or not _close(line[i - 1], p, 0.3)]
        if len(line) < 2:
            continue

        for run in clip_line(line):
            length = 0.0
            for i in range(len(run) - 1):
                length += math.hypot(run[i + 1][0] - run[i][0],
                                     run[i + 1][1] - run[i][1])
            if length < 3.0:
                continue
            mid = run[len(run) // 2]
            roads.append({
                "id": f"way/{el.get('id')}/{len(roads)}",
                "osm_id": el.get("id"),
                "name": tags.get("name"),
                "highway": hw,
                "class": road_class,
                "width": width,
                "lanes": parse_float(tags.get("lanes")),
                "oneway": tags.get("oneway") in ("yes", "true", "1", "-1"),
                "surface": tags.get("surface"),
                "length_m": round(length, 1),
                "centerline": run,
                "center": [mid[0], mid[1]],
            })

    return roads


# --------------------------------------------------------------------------
# İşleme: parklar / yeşil alanlar
# --------------------------------------------------------------------------

def park_kind(tags: dict) -> str | None:
    if tags.get("leisure") == "park":
        return "park"
    if tags.get("landuse") == "grass":
        return "grass"
    if tags.get("leisure") == "garden":
        return "garden"
    if tags.get("landuse") == "recreation_ground":
        return "grass"
    if tags.get("leisure") == "pitch":
        return "pitch"
    return None


def process_parks(elements: list[dict]) -> list[dict]:
    parks: list[dict] = []
    for el in elements:
        tags = el.get("tags") or {}
        kind = park_kind(tags)
        if not kind:
            continue
        for ring in element_rings(el):
            area = shoelace_area(ring)
            if area < 40.0:
                continue
            clipped = clip_ring(ring)
            if clipped is None or shoelace_area(clipped) < 40.0:
                continue
            c = polygon_centroid(clipped)
            parks.append({
                "id": f"{el.get('type')}/{el.get('id')}/{len(parks)}",
                "osm_id": el.get("id"),
                "osm_type": el.get("type"),
                "kind": kind,
                "name": tags.get("name"),
                "polygon": clipped,
                "center": [c[0], c[1]],
                "area_m2": round(area, 1),
                "visible_area_m2": round(shoelace_area(clipped), 1),
                "surface": tags.get("surface"),
                "sport": tags.get("sport"),
            })
    return parks


# --------------------------------------------------------------------------
# İşleme: ağaçlar
# --------------------------------------------------------------------------

def process_trees(elements: list[dict]) -> list[dict]:
    trees: list[dict] = []
    for el in elements:
        tags = el.get("tags") or {}
        if tags.get("natural") != "tree" or el.get("type") != "node":
            continue
        lat, lon = el.get("lat"), el.get("lon")
        if lat is None or lon is None:
            continue
        x, z = project(lat, lon)
        if not point_in_bbox(x, z, 0.0):   # ağaçlar bbox dışına çıkmaz
            continue
        rng = deterministic_rng(f"tree/{el.get('id')}")
        trees.append({
            "id": f"node/{el.get('id')}",
            "osm_id": el.get("id"),
            "x": x,
            "z": z,
            "height": round(rng.uniform(5.5, 11.5), 2),
            "radius": round(rng.uniform(1.7, 3.4), 2),
            "leaf_type": tags.get("leaf_type", "broadleaved"),
            "genus": tags.get("genus"),
        })
    return trees


# --------------------------------------------------------------------------
# İşleme: POI / amenity
# --------------------------------------------------------------------------

POI_CATEGORY = {
    "restaurant": "yeme-icme", "fast_food": "yeme-icme", "cafe": "yeme-icme",
    "bakery": "yeme-icme", "bar": "yeme-icme", "pub": "yeme-icme",
    "food_court": "yeme-icme", "ice_cream": "yeme-icme",
    "school": "egitim", "kindergarten": "egitim", "university": "egitim",
    "college": "egitim", "library": "egitim", "driving_school": "egitim",
    "language_school": "egitim", "music_school": "egitim",
    "hospital": "saglik", "clinic": "saglik", "pharmacy": "saglik",
    "doctors": "saglik", "dentist": "saglik", "veterinary": "saglik",
    "bank": "finans", "atm": "finans", "bureau_de_change": "finans",
    "fuel": "ulasim", "parking": "ulasim", "bus_station": "ulasim",
    "taxi": "ulasim", "car_rental": "ulasim", "bicycle_rental": "ulasim",
    "place_of_worship": "ibadet", "mosque": "ibadet",
    "marketplace": "ticaret", "supermarket": "ticaret",
    "convenience": "ticaret", "mall": "ticaret",
    "playground": "spor", "fitness_centre": "spor",
    "sports_centre": "spor", "swimming_pool": "spor", "pitch": "spor",
    "police": "guvenlik", "fire_station": "guvenlik",
    "community_centre": "sosyal", "social_facility": "sosyal",
    "childcare": "sosyal", "toilets": "altyapi", "bench": "altyapi",
    "waste_basket": "altyapi", "drinking_water": "altyapi",
    "post_office": "kamu", "townhall": "kamu",
}


def process_pois(elements: list[dict]) -> list[dict]:
    pois: list[dict] = []
    for el in elements:
        tags = el.get("tags") or {}
        amenity = tags.get("amenity")
        shop = tags.get("shop")
        tourism = tags.get("tourism")
        if not (amenity or shop or tourism):
            continue

        if el.get("type") == "node":
            lat, lon = el.get("lat"), el.get("lon")
            if lat is None:
                continue
            x, z = project(lat, lon)
            geometry = None
        elif el.get("type") == "way":
            ring = way_ring(el)
            if not ring:
                continue
            c = polygon_centroid(ring)
            x, z = c[0], c[1]
            geometry = clip_ring(ring)
        else:
            continue

        if not point_in_bbox(x, z, 0.0):
            continue

        key = amenity or shop or tourism
        pois.append({
            "id": f"{el.get('type')}/{el.get('id')}",
            "osm_id": el.get("id"),
            "osm_type": el.get("type"),
            "name": tags.get("name"),
            "amenity": amenity,
            "shop": shop,
            "tourism": tourism,
            "category": POI_CATEGORY.get(key, "diger"),
            "x": x,
            "z": z,
            "geometry": geometry,
            "tags": {k: v for k, v in tags.items()
                     if k in ("amenity", "shop", "tourism", "name",
                              "addr:street", "addr:housenumber",
                              "opening_hours", "cuisine", "brand",
                              "phone", "website")},
        })
    return pois


# --------------------------------------------------------------------------
# İşleme: su
# --------------------------------------------------------------------------

def process_water(elements: list[dict]) -> list[dict]:
    water: list[dict] = []
    for el in elements:
        tags = el.get("tags") or {}
        is_pool = tags.get("leisure") == "swimming_pool"
        if tags.get("natural") != "water" and not is_pool:
            continue
        if el.get("type") != "way":
            continue
        ring = way_ring(el)
        if not ring or shoelace_area(ring) < 15.0:
            continue
        clipped = clip_ring(ring)
        if clipped is None or shoelace_area(clipped) < 15.0:
            continue
        c = polygon_centroid(clipped)
        water.append({
            "id": f"way/{el.get('id')}",
            "kind": "pool" if is_pool else "water",
            "name": tags.get("name"),
            "polygon": clipped,
            "center": [c[0], c[1]],
            "area_m2": round(shoelace_area(clipped), 1),
        })
    return water


# --------------------------------------------------------------------------
# Ana akış
# --------------------------------------------------------------------------

def main() -> int:
    force = "--force" in sys.argv
    no_cache = "--no-cache" in sys.argv

    # --- CLI: --bbox "S,W,N,E"  --center "lat,lon"  --variant ad ---
    argv = sys.argv[1:]
    variant = "bbox"
    center_override: tuple[float, float] | None = None
    south, west = BBOX["south"], BBOX["west"]
    north, east = BBOX["north"], BBOX["east"]

    for i, arg in enumerate(argv):
        nxt = argv[i + 1] if i + 1 < len(argv) else None
        if arg == "--bbox" and nxt:
            south, west, north, east = (float(v) for v in nxt.split(","))
        elif arg == "--center" and nxt:
            clat, clon = (float(v) for v in nxt.split(","))
            center_override = (clat, clon)
        elif arg == "--variant" and nxt:
            variant = nxt
    if "--bbox-center" in argv:
        center_override = None   # bbox'ın geometrik merkezini kullan

    apply_config(south, west, north, east, center_override, variant)

    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, OSError):
        pass

    span_x = XMAX - XMIN
    span_z = ZMAX - ZMIN

    print("=" * 68)
    print(" Mavişehir 3D — OSM veri çekme ve işleme")
    print("=" * 68)
    print(f" BBox   : S={BBOX['south']}  W={BBOX['west']}  "
          f"N={BBOX['north']}  E={BBOX['east']}")
    print(f" Merkez : {CENTER[0]}, {CENTER[1]}")
    print(f" Ölçek  : 1° lat = {M_PER_DEG_LAT:.0f} m | "
          f"1° lon = {M_PER_DEG_LON:.1f} m")
    print(f" Yerel  : x [{XMIN:.1f}, {XMAX:.1f}]  z [{ZMIN:.1f}, {ZMAX:.1f}]")
    print(f" Alan   : {span_x:.1f} m × {span_z:.1f} m "
          f"({span_x * span_z / 10000:.2f} ha)")
    print("-" * 68)

    data = fetch_overpass(force=force, use_cache=not no_cache)
    elements = data.get("elements") or []
    print(f"[i] Ham element sayısı: {len(elements)}")

    buildings = process_buildings(elements)
    promoted = promote_site_towers(buildings)
    if promoted:
        print(f"[i] Site grubu kuralı: {promoted} blok kuleye yükseltildi")
    roads = process_roads(elements)
    parks = process_parks(elements)
    trees = process_trees(elements)
    pois = process_pois(elements)
    water = process_water(elements)

    by_kind: dict[str, int] = {}
    for b in buildings:
        by_kind[b["kind"]] = by_kind.get(b["kind"], 0) + 1
    by_road_class: dict[str, int] = {}
    for r in roads:
        by_road_class[r["class"]] = by_road_class.get(r["class"], 0) + 1
    by_park_kind: dict[str, int] = {}
    for p in parks:
        by_park_kind[p["kind"]] = by_park_kind.get(p["kind"], 0) + 1

    document = {
        "meta": {
            "name": "Mavişehir Pamukkale Sitesi — 3B Açık Dünya",
            "variant": variant,
            "city": "İzmir / Karşıyaka / Mavişehir",
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "source": "OpenStreetMap (ODbL) via Overpass API",
            "attribution": "© OpenStreetMap contributors",
            "osm_timestamp": (data.get("osm3s") or {}).get("timestamp_osm_base"),
            "bounds": BBOX,
            "center": {"lat": CENTER[0], "lon": CENTER[1]},
            "size_m": {"x": round(span_x, 1), "z": round(span_z, 1)},
            "local_extent": {
                "xmin": round(XMIN, 1), "xmax": round(XMAX, 1),
                "zmin": round(ZMIN, 1), "zmax": round(ZMAX, 1),
            },
            "boundary_roads": {
                "north": "Aziz Nesin Bulvarı",
                "west": "Hasan Tahsin Uzer Caddesi",
                "south": "Opera Caddesi",
            },
            "classification_rules": {
                "highrise": "building:levels >= 8 (Pamukkale blokları: 14-16 kat, 44-52 m)",
                "villa": f"taban <= {VILLA_AREA_MAX:.0f} m² ve kat <= {VILLA_LEVELS_MAX} (8-10 m, kırma çatı)",
                "lowrise": f"{' / '.join(sorted(LOWRISE_TAGS))} veya taban > {BIG_BLOCK_AREA:.0f} m²",
                "mid": "kalan ara yoğunluk blokları",
            },
        },
        "projection": {
            "type": "local-equirectangular",
            "origin_lat": CENTER[0],
            "origin_lon": CENTER[1],
            "m_per_deg_lat": M_PER_DEG_LAT,
            "m_per_deg_lon": round(M_PER_DEG_LON, 4),
            "axes": {
                "x": "east (+) / west (-)",
                "z": "south (+) / north (-)",
                "y": "up (+)",
            },
            "formula": "x=(lon-lon0)*111320*cos(lat0); z=-(lat-lat0)*111320",
        },
        "buildings": buildings,
        "roads": roads,
        "parks": parks,
        "trees": trees,
        "pois": pois,
        "water": water,
        "stats": {
            "buildings": len(buildings),
            "buildings_by_kind": by_kind,
            "roads": len(roads),
            "roads_by_class": by_road_class,
            "parks": len(parks),
            "parks_by_kind": by_park_kind,
            "trees": len(trees),
            "pois": len(pois),
            "water": len(water),
        },
    }

    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as fh:
        json.dump(document, fh, ensure_ascii=False, separators=(",", ":"))

    size_kb = os.path.getsize(OUT_JSON) / 1024.0

    print("-" * 68)
    print(f"[OK] Yazıldı: {OUT_JSON}  ({size_kb:.1f} KB)")
    print("-" * 68)
    print(f" BİNALAR : {len(buildings):4d}  {by_kind}")
    print(f" YOLLAR  : {len(roads):4d}  {by_road_class}")
    print(f" PARKLAR : {len(parks):4d}  {by_park_kind}")
    print(f" AĞAÇLAR : {len(trees):4d}")
    print(f" POI     : {len(pois):4d}")
    print(f" SU      : {len(water):4d}")

    named_roads = sorted({r["name"] for r in roads if r["name"]})
    if named_roads:
        print("-" * 68)
        print(f" İsimli yollar ({len(named_roads)}):")
        for n in named_roads:
            print(f"   - {n}")

    towers = [b for b in buildings if b["kind"] == "highrise"]
    if towers:
        print("-" * 68)
        print(f" Yüksek bloklar ({len(towers)}):")
        for b in sorted(towers, key=lambda t: -t["height"])[:12]:
            print(f"   - {b['levels']} kat / {b['height']} m / "
                  f"{b['area_m2']:.0f} m² @ ({b['center'][0]:.0f}, "
                  f"{b['center'][1]:.0f})")
    print("=" * 68)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
