# Mavişehir 3D — GTA Tarzı Açık Dünya Motoru

İzmir / Karşıyaka / Mavişehir (Pamukkale Sitesi ve çevresi) bölgesinin
OpenStreetMap verisinden üretilen, tarayıcıda çalışan 3B açık dünya
gezinti motoru.

**Veri tabanı:** `mavisehir_map_streets.json` (Aziz Nesin Bulvarı, Opera
Caddesi ve Hasan Tahsin Uzer Caddesi ile sınırlanan bölge).

## Hızlı başlangıç

```bash
npm install
npm run dev      # http://127.0.0.1:5173/
npm run build    # dist/ üretimi
npm run preview  # üretim derlemesini sun
```

## Kontroller

| Tuş | İşlev |
|---|---|
| `W A S D` | Yürü |
| `Shift` | Koş |
| `Space` | Zıpla (tek basış = tek zıplama) |
| `Fare` | 360° omuz kamerası |
| `Tekerlek` | Yakınlaş / uzaklaş |
| `Esc` | İmleci serbest bırak |

## ✏️ Yerleşimi elle düzenleme

**Dosya:** `src/stage1Config.js`

### Villalar — `VILLA_LAYOUT`

64 villa **tek tek, açık koordinat listesi** olarak yazılıdır. Her satır bir ev:

```js
export const VILLA_LAYOUT = [
  // ── sıra 1  (z = -164) ─────────────────────────────
  { x:    98.6, z:  -164.0, rot:  0 },  // #01
  { x:   109.4, z:  -164.0, rot: 90 },  // #02
  ...
]
```

| Alan | Anlamı |
|---|---|
| `x` | Doğu (+) / batı (−), metre |
| `z` | Güney (+) / kuzey (−), metre — **kuzey NEGATİF** |
| `rot` | `0` = mahya kuzey-güney, `90` = mahya doğu-batı |
| `w`, `d`, `h` | *(isteğe bağlı)* o villa için özel ölçü |
| `garden` | *(isteğe bağlı)* `false` → bahçesiz |

Satır ekleyip silebilirsin — liste kaç eleman içerirse o kadar villa çizilir.

**Geçerli alan:** `x ∈ [70, 443]` · `z ∈ [-286, 34]`

**Villa koymaman gereken z aralıkları** (apartman blokları):
```
kuzey bloklar : z ∈ [-235.1, -175.7]
güney bloklar : z ∈ [ -61.2,   -1.8]
serbest bant  : z ∈ [-172, -65]
```

### Apartmanlar — `BLOCK_ROWS`

```js
{ id: 'kuzey', palette: 'pink', z: -208.5,
  xs: [119.1, 178.2, 238.7, 300.5, 362.1, 421.3],
  size: { w: 28.4, d: 59.4 }, height: 48.8 }
```

`palette`: `'pink'` (gül kurusu) veya `'blue'` (çelik mavisi).

### Merkez park — `CENTER_PARK`

`cx`, `cz`, `w`, `d` ile parkı kaydırabilirsin.

### Düzenledikten sonra

```bash
npm run build     # derleme kontrolü
npm run dev       # tarayıcıda gör
```

`npm run dev` açıkken dosyayı kaydetmen yeterli — sayfa otomatik yenilenir.

## Adım 6 — Uydu görüntüsü kılavuzuna göre yerleşim revizyonu

Yerleşim, kullanıcının işaretlediği uydu görüntüsüyle (kırmızı = apartman,
yeşil = villa çatısı) hizalandı.

### Düzeltilen 4 hata

| # | Hata | Düzeltme |
|---|---|---|
| 1 | Villa sıraları apartman bloklarının **içine** giriyordu | Villa bantları bloklar arasındaki serbest zona taşındı |
| 2 | Villalar tek tek diziliydi | **İkiz çift** düzenine geçildi (çiftin evleri 90° farklı) |
| 3 | Villa çatı alınları **yanlara taşıyordu** ("yelken" görünümü) | Mahya X ekseninde olduğu için alınlar ±X'e alındı |
| 4 | Ortada park yoktu | Merkez park + havuz + sosyal tesis eklendi |

### Gerçek blok Z aralıkları (OSM)

```
kuzey blok : [-235.1, -175.7]
güney blok : [ -61.2,   -1.8]
serbest villa bandı: z ∈ [-172, -65]
```

Villa sıraları artık bu bandın içinde: `rowZ = [-164, -146, -96, -78]`
(2 kuzey sırası + park + 2 güney sırası).

### Doğrulanan yerleşim

| Öğe | Değer |
|---|---|
| Apartman bloğu | 12 (6 pembe + 6 mavi) |
| Villa | 64 (8 çift × 2 ev × 4 sıra) |
| **Villa ↔ villa çakışması** | **0** |
| **Villa ↔ apartman çakışması** | **0** |
| Sınır dışı bina | 0 |
| Çizim çağrısı | 30–62 |

![Yerleşim kuşbakışı](docs/yerlesim-kusbakisi.png)
![İkiz villalar](docs/vikiz-villa.png)
![Merkez park](docs/merkez-park.png)

## Adım 5 — 1. Etap sınırlandırması ve modüler modeller

### 1. Etap harita sınırı

Sahne artık **yalnızca** şu 4 GPS köşesinin oluşturduğu dikdörtgeni gösterir
(`src/stage1Config.js` → `STAGE1_CORNERS`):

| Köşe | Enlem | Boylam |
|---|---|---|
| Kuzeybatı | 38.472285973088184 | 27.075354485620707 |
| Kuzeydoğu | 38.472317469365294 | 27.079635294358557 |
| Güneybatı | 38.46944891461255 | 27.07538131104788 |
| Güneydoğu | 38.469465714679664 | 27.07933488693872 |

Yerel metre karşılığı: **x [70.1, 443.2] · z [-285.8, 33.5]** (373 × 319 m).

Bu dikdörtgenin dışındaki **bina, yol ve çim render edilmez** (`world.js`
içinde `inStage()` / `ringInStage()` filtreleri). 2. Etap tamamen gizlidir.

### 2. Modüler model dosyaları

Bina görünümü iki bağımsız şablona ayrıldı:

| Dosya | Sorumluluk |
|---|---|
| `src/models/ApartmentBlockModel.js` | 12 büyük konut bloğunun tamamı |
| `src/models/VillaModel.js` | 64 villa + bahçe/çit |
| `src/models/geometryUtils.js` | paylaşılan kutu/çatı/UV araçları |
| `src/stage1Config.js` | sınır + yerleşim (kaç blok, kaç villa, nerede) |

`world.js` artık yalnızca **yerleşim** yapar; görünümü değiştirmek için
model dosyalarını düzenlemek yeterlidir.

### Sahne içeriği (doğrulanmış)

| Öğe | Adet |
|---|---|
| Büyük konut bloğu | **12** (6 pembe + 6 mavi) |
| Villa + bahçe | **64** |
| Toplam bina kaydı | 76 |
| Sınır dışı bina | **0** |

Blok ölçüsü OSM gerçek ayak izine göre **28.4 m × 59.4 m** (önceden yanlışlıkla
59.4 × 59.4 idi). Tüm binalar `y = 0` zeminine basar (ölçülen minY = 0.00).

### 4. Karakter hızı

| | Önce | Sonra |
|---|---|---|
| Yürüme | 4.2 m/s | **6.6 m/s** |
| Koşma | 8.6 m/s | **12.5 m/s** |
| Yer ivmesi | 14 | **22** |

Zıplama fiziği korundu (tepe 1.26 m, iniş `y = 0`).

## Mimari (Adım 3 — görsel detaylandırma)

```
index.html            HUD, yükleme ve başlangıç ekranı
src/main.js           render döngüsü, girdi→fizik→kamera→HUD zinciri
src/world.js          OSM verisinden sahne kurulumu (bina/yol/park)
src/textures.js       prosedürel PBR cephe dokuları (CanvasTexture)
src/stage1Config.js   1. Etap sınırı + blok/villa yerleşim planı
src/models/ApartmentBlockModel.js  12 büyük blok şablonu
src/models/VillaModel.js           64 villa + bahçe şablonu
src/models/geometryUtils.js        paylaşılan geometri araçları
src/player.js         eklemli karakter + prosedürel animasyon
src/camera.js         omuz kamerası (spring-damper, zoom, duvar kaçınma)
src/collision.js      AABB çarpışma + eksen bazlı kayma (sliding)
src/minimap.js        dairesel canlı mini-map
src/input.js          klavye / fare / PointerLock
scripts/run-vite.mjs  Vite sarmalayıcı (Windows geçici dizin sorunu)
scripts/smoke-test.mjs  gerçek Chrome'da çalışma zamanı testi
scripts/verify.mjs      palet dağılımı + geometri bütçesi doğrulaması
scripts/final-shots.mjs cephe doğrulama ekran görüntüleri
```

## Bina mimarisi

Eklenen üç gerçek fotoğraftaki Pamukkale mimarisi uygulandı.

### Kule (`highrise`, 16–17 kat / 48–50 m)

Düz kutu yerine çok parçalı kütle:

- **İki beyaz düşey yan kanat** (sağır duvar) — yan yüzde doku yatayda
  tekrar etmez, tek dikey pencere şeridi görünür (`2.jpg` sağ ön plan).
- **Ortada kademeli gövde** — ön/arka cephe `inset` kadar içeri çekik.
- **Taç parapet duvarı** çatı çevresinde + **çatı düzlemi**.
- **Asansör / makine dairesi kulesi** ve üzerinde ikinci parapet.

### İki cephe paleti (fotoğraf 1'deki ayrım)

| Konum | Bant rengi | Ölçülen |
|---|---|---|
| Kuzey sıra (`z < merkez`) | **gül kurusu / kiremit kırmızısı** `#a3706a` | 35 blok |
| Güney sıra (`z ≥ merkez`) | **çelik mavisi** `#7e99b2` | 10 blok |

Her ikisinde de araya **beyaz düşey kolonlar** girer.

### Villa (`villa`, 2 kat / 7,5 m)

Beyaz sıvalı gövde + **beşik (kırma) kiremit çatı** geometrisi
(iki eğik düzlem + iki üçgen alın + saçak bandı). Mahya uzun kenar
boyunca; gerekirse kütle 90° döndürülür.

## Prosedürel PBR dokular

Tüm dokular `CanvasTexture` olarak **bir kez** üretilip paylaşılır:

| Doku | Boyut | İçerik |
|---|---|---|
| `highriseRose` / `highriseBlue` | 1024² | 3 koy × 4 kat: cam şeritleri, beyaz doğrama, balkon nişi, panjur, klima üniteleri |
| `highriseSide` | 512² | sağır duvar + dar dikey pencere şeridi + klima |
| `villaWall` | 512² | sıva, pencereler, panjurlar, kapı, kat silmesi |
| `villaRoof` | 512² | kiremit sıraları (değişken ton + derz) |

`bumpMap` ve `roughnessMap` **aynı** gri tonlama haritasından türetilir
(renk dokusunun parlaklığından, kontrast 1.6):

- koyu piksel (cam) → girinti + pürüzsüz
- açık piksel (sıva) → çıkıntı + pürüzlü

Bu, gerçek cephe davranışına yakın ve tek ek doku ile ucuzdur.

## Performans

Tüm bina parçaları malzeme anahtarına göre **`mergeGeometries`** ile
birleştirilir; sahneye 206 binanın tamamı **7 birleşik mesh** olarak girer.

| Ölçüm | Adım 2 (kutular) | Adım 3 (detaylı) |
|---|---|---|
| Çizim çağrısı | 266 | **57–63** |
| Üçgen | 11 188 | 35 812 |
| Bina mesh grubu | 206 | **7** |

Geometri ~3× arttı ama çizim çağrısı **~4× azaldı** — detay artışı
performansa mal olmadı.

## Düzeltilen hatalar

1. **Gökyüzünde elmas biçimli yırtık** — sky küresi yarıçapı 4000,
   kamera `far` 4200'tü; kamera z=263'teyken kürenin arka yüzü far
   düzlemine girip kırpılıyordu. Sky kameraya her karede taşınıyor ve
   yarıçap 2600'e indirildi.
2. **Yan cephede "parmaklık" görünümü** — yan kanat dokusu yatayda 2,4×
   tekrar ediyordu. Kanat UV'si `singleX` ile tek döşemeye sabitlendi.
3. **Cephe fazla koyu** — balkon gölgesi (%30) ve cam oranı (%72) beyaz
   sıvayı ezmişti; gölge %13'e, cam %66'ya, bant kalınlığı 0,78 m'ye
   çekildi.

## Veri hattı (Adım 1)

## Dünya içeriği (motor sahnesi)

| Öğe | Adet | Not |
|---|---|---|
| Bina | **206** | 45 yüksek blok · 123 villa · 30 ara · 8 alçak |
| Yol | **260** | bulvar 14 m · site içi 7 m · yaya 3 m |
| Park / çim | **16** | poligon |
| Çarpışma kutusu | **206** | bina başına bir AABB |

Binalar `y = 0` zeminine oturan sade `BoxGeometry` kutulardır:

- **Pamukkale blokları:** 14–16 kat → **48–50 m**
- **Villalar:** **7,5 m**
- Ara/alçak yapılar: veriden (6–30 m)

Kullanıcı isteğiyle sahneye **ağaç ve araç konmamıştır**; yollar,
kaldırımlar, park çimi ve binalar bulunur.

## Fizik ve kamera notları

- **Sliding collision:** Hareket X ve Z eksenlerinde ayrı ayrı denenir;
  çarpışan eksen iptal edilir, diğeri uygulanır. Duvar boyunca kayma bu
  şekilde doğal olarak oluşur. Ölçüm: duvara 45° açıyla koşarken 2,6 s'de
  12,8 m teğetsel kayma.
- **Kamera:** Kare hızından bağımsız üstel sönümleme
  (`k = 1 - exp(-ω·dt)`) kullanılır. Açık Euler yayı düşük FPS'te
  ıraksadığı için bu kararlı biçim tercih edildi.
- **Kamera duvar kaçınması:** Pivot'tan geriye ışın taranır; bina
  varsa mesafe kısaltılır (daralma hızlı, açılma yavaş).

## Performans

Gerçek GPU'da akıcı çalışır (~250 çizim çağrısı, ~11 bin üçgen).
Başsız (headless) Chrome yazılım rasterleştirici ile ölçülen 9–30 FPS
değerleri donanım hızlandırmayı yansıtmaz.

## Veri hattı (Adım 1)

# Mavişehir 3D — Veri Katmanı (Adım 1)

İzmir / Karşıyaka / Mavişehir bölgesi için OpenStreetMap verisini çekip,
tarayıcıda çalışacak 3B açık dünya motoru (Three.js) için metre cinsinden
yerel Kartezyen koordinatlara dönüştüren veri hattı.

## Klasör yapısı

```
mavisehir-3d/
├── fetch_map.py                          # veri çekme + işleme scripti
├── data/
│   ├── raw_osm.json                      # ham Overpass yanıtı (önbellek)
│   └── raw_osm_streets.json              # ham yanıt — cadde sınırlı varyant
└── public/data/
    ├── mavisehir_map.json                # istenen bbox (38.4732, 27.0725, 38.4782, 27.0815)
    └── mavisehir_map_streets.json        # cadde sınırlarıyla tanımlı bbox
```

## Kullanım

```bash
python fetch_map.py                    # istenen bbox, önbellek varsa kullanır
python fetch_map.py --force            # önbelleği yok say, yeniden çek
python fetch_map.py --no-cache         # önbellek okuma/yazma yok
python fetch_map.py --bbox 38.4659,27.0664,38.4736,27.0827 \
                    --bbox-center --variant streets
```

CLI seçenekleri:

| Seçenek | Açıklama |
|---|---|
| `--bbox "S,W,N,E"` | Hedef dikdörtgeni değiştirir |
| `--center "lat,lon"` | Projeksiyon merkezini değiştirir |
| `--bbox-center` | Merkezi bbox'ın geometrik ortası yapar |
| `--variant ad` | Çıktı dosyası son ekini belirler |
| `--force` / `--no-cache` | Önbellek denetimi |

## Projeksiyon

Merkez `(lat0, lon0) = (38.4757, 27.0770)`:

```
x = (lon - lon0) * 111320 * cos(lat0)     # doğu +, batı -
z = -(lat - lat0) * 111320                # güney +, kuzey -
y = yukarı +
```

`z` ekseni negatiftir (kuzey = -Z), böylece Three.js'in varsayılan
kamera yönelimiyle (-Z ileri) doğrudan uyumludur.
`cos(38.4757°)` nedeniyle 1° boylam ≈ **87 149 m**, 1° enlem = **111 320 m**.

## Bina sınıflandırma

| Sınıf | Kural | Yükseklik | Çatı |
|---|---|---|---|
| `highrise` | `building:levels >= 8` **veya** site grubu kuralı | 44–52 m (14–16 kat) | düz |
| `villa` | taban ≤ 420 m² ve kat ≤ 3 | 8–10 m | kırma (`gabled`) |
| `lowrise` | AVM / spor salonu / inşaat / taban > 3000 m² | 6–22 m | düz |
| `mid` | kalan ara yoğunluk blokları | 8–30 m | alana göre |

**Site grubu kuralı:** OSM'de bir sitenin (ör. `Pamukkale 3`, `Pamukkale 07`)
yalnızca bazı bloklarında `building:levels` bulunur. `promote_site_towers()`
blokları site adı köküne göre gruplar; grup ≥ 3 üyeli, medyan taban ≥ 550 m²
ve en az bir blokta kat ≥ 8 ise, kat etiketi olmayan kardeşler de kule sayılır.
Bu olmadan Pamukkale'nin 6 bloğu yanlışlıkla "mid" kalıyordu.

## Yol sınıfları

| Sınıf | `highway` etiketleri | Genişlik |
|---|---|---|
| `bulvar` | motorway / trunk / primary / secondary / tertiary (+link) | 14 m |
| `site` | residential / service / unclassified / living_street / track | 7 m |
| `yaya` | pedestrian / footway / path / cycleway / steps | 3 m |

## Geometri işleme notları

- **BBox kırpma:** Overpass, bbox'ı kesen yolları **tam** olarak döndürür;
  geometri sınırların dışına taşar. Binalar/parklar Sutherland–Hodgman ile
  dikdörtgene kırpılır, yollar içeride kalan parçalara bölünür.
  Ham veride bina köşeleri `x ∈ [-700, 700]` aralığına taşıyordu; kırpma
  sonrası tüm köşe ve yol noktaları bbox içinde.
- **Sınıflandırma kırpma öncesi** yapılır; böylece sınırda kesilen bir yapının
  taban alanı yanlış hesaplanmaz. Her ikisi de JSON'da saklanır
  (`area_m2` / `visible_area_m2`).
- **Multipolygon:** relation üyeleri `stitch_rings()` ile kapalı halkalara
  dikilir.
- **Determinizm:** rastgele yükseklik/yarıçap değerleri `md5(id)` tohumlu
  `random.Random` ile üretilir — her çalıştırmada aynı sonuç.

## Veri kaynağı ve erişim notu

Veri OpenStreetMap'ten (ODbL) alınır. Script birincil olarak
`https://overpass-api.de/api/interpreter` adresini dener; bu makineden o
host'a TCP bağlantısı kurulamadığı için (Hetzner IP'leri zaman aşımı)
sırasıyla `overpass.openstreetmap.fr`, `overpass.kumi.systems`,
`overpass.private.coffee` ve `overpass.osm.ch` aynalarına düşer.
Üretilen dosyalar `overpass.openstreetmap.fr` aynasından
(`timestamp_osm_base: 2026-12-07T07:38:43Z`) alınmıştır.

Atıf: © OpenStreetMap contributors.

## JSON şeması

```jsonc
{
  "meta":       { /* bbox, merkez, boyut, sınıflandırma kuralları */ },
  "projection": { /* formül, ölçek, eksen yönleri */ },
  "buildings":  [ { id, kind, zone, name, footprint[[x,z]...], center,
                    area_m2, visible_area_m2, levels, height, roof, tags } ],
  "roads":      [ { id, name, highway, class, width, length_m,
                    centerline[[x,z]...], center } ],
  "parks":      [ { id, kind, name, polygon[[x,z]...], area_m2 } ],
  "trees":      [ { id, x, z, height, radius, leaf_type } ],
  "pois":       [ { id, name, amenity, shop, category, x, z, tags } ],
  "water":      [ { id, kind, polygon, area_m2 } ],
  "stats":      { /* sayımlar */ }
}
```
