# Tickstream

[English](README.md) · **Türkçe**

**Canlı demo: [tickstream-azure.vercel.app](https://tickstream-azure.vercel.app)**. Simülatörü 1000 mesaj/sn'ye
çıkarın, sonra **Drop connection** ile bağlantıyı düşürüp kendi kendine toparlanmasını izleyin.

Yoğun fiyat akışı altında akıcı kalan, gerçek zamanlı bir kripto piyasa ekranı. Coinbase Exchange
WebSocket akışından 20 pariteyi canlı izler; seçili parite için **canlı emir defteri** ve **fiyat grafiği**
gösterir. Saniyede 10–1000 güncelleme üreten bir simülatör sayesinde render hattı zorlanabilir ve
**ölçülebilir**. Her şey Coinbase'in ücretsiz, kimlik doğrulama gerektirmeyen uç noktalarını kullanır.

**Gerçek ve simüle veri her zaman etiketlidir:** simüle fiyatların üstünde uyarı bandı vardır; emir defteri ve
grafik yalnızca gerçek Coinbase verisi gösterir; bağlantı koptuğunda fiyatlar soluklaşır ve ne kadar eski
oldukları yazar.

Proje bilerek iki aşamada geliştirildi: önce her mesajda yeniden render eden **naif** sürüm
([`naive-baseline`](https://github.com/aysecetin/tickstream/tree/naive-baseline) etiketi) yazılıp ölçüldü, sonra
**optimize** sürüm aynı yöntemle ölçüldü.

**Teknolojiler:** Next.js 16 (App Router) · React 19 · TypeScript (strict) · Zustand · Vitest

**Ekran görüntüleri** (canlı siteden):

| Canlı Coinbase verisi: liste, grafik, emir defteri | Seçili parite: 24 saatlik grafik + emir defteri |
|---|---|
| ![Canlı görünüm](docs/screenshots/live.jpg) | ![ETH detay paneli ve emir defteri](docs/screenshots/book.jpg) |
| **Simülatör, 1000 mesaj/sn:** 60 FPS, "simüle" etiketi; grafik ve defter gizli | **Bağlantı koptu:** fiyatlar soluk, veri yaşı yazıyor, geri çekilmeyle yeniden bağlanıyor |
| ![Simülatör 1000 mesaj/sn](docs/screenshots/simulator.jpg) | ![Bayat veri uyarısı](docs/screenshots/stale.jpg) |

## Tek ekranda vaka çalışması

| | |
|---|---|
| **Problem** | Bir piyasa ekranına saniyede yüzlerce güncelleme gelir, hem de dalgalar hâlinde. Her mesajda yeniden render etmek, FPS düşmeden çok önce ana iş parçacığını boşa harcar. |
| **Araştırma** | Önce naif sürüm yazılıp ölçüldü: mesaj başına 20 satır render; 6× yavaşlatılmış CPU'da, 1000 mesaj/sn'de 8,5–10 FPS ve 430 ms gecikme. Coinbase'in kendisi de ölçüldü: aynı 5 saniye içinde 24–256 mesaj/sn. |
| **Karar** | Parite başına birleştirme (coalescing), kare başına tek güncelleme, satır bazlı abonelik. Emir defteri için sıralı dizi + ikili arama ve görünen kısım değişmediğinde render atlama. |
| **Başarısız deney** | Ders kitabındaki "sadece opacity animasyonu" çözümü önce durumu *kötüleştirdi* (80 katman); satır başına tek katman (20 katman) en hızlısı çıktı. Yol boyunca kendi ölçüm araçlarımızda dört hata bulunup düzeltildi. |
| **Ölçülmüş sonuç** | 6× CPU, 1000 mesaj/sn: **59,6–60 FPS, 19–27 ms gecikme**; naif sürümde 8,5–10,2 FPS ve 430 ms. |
| **Sınırlamalar** | Örneğin 6× CPU'da BTC emir defterine geçiş hâlâ bir kez 66–83 ms'lik bir kare kaybettiriyor (aşağıda). |

## Sonuçlar

**6× CPU yavaşlatma, 1000 mesaj/sn** (Chrome DevTools; düşük seviye bir telefona yaklaşır):

| | Naif | Optimize render | **Yayındaki sürüm** (+ yalnızca compositor flash) |
|---|---:|---:|---:|
| FPS | 8,5–10,2 | 32,6–52,9 | **59,6–60,0** |
| Ortalama gecikme | 430 ms | 38–85 ms | **19–27 ms** |
| JS + React'e giden ana iş parçacığı süresi | 652–750 ms/sn | 60–85 ms/sn | 99–101 ms/sn |
| Saniyede gerçekten işlenen mesaj | 574–666 | 996–1000 | **997–1000** |
| Mesaj başına satır render | 20 | 0,3–0,5 | 0,5–0,6 |

Aralıklar ayrı ölçüm turlarındandır; 6×'te turlar arası fark büyüktür. Hızlı bir makinede (MacBook Air M2, 1×)
iki sürüm de 60 FPS tutar, ama 1000 mesaj/sn'de naif sürüm ana iş parçacığında **137 ms/sn** harcar,
optimize sürüm **23 ms/sn**. FPS tek başına bu maliyeti göstermez.

**Emir defteri** (canlı Coinbase, Brave, M2): 1×'te ana iş parçacığına yaklaşık +30 ms/sn ekler, FPS değişmez.
BTC'ye geçişte (~890 KB snapshot, ~34.000 seviye) ayrıştırma + kurulum 1×'te 14–24 ms (kare kaybı yok),
6×'te 41–58 ms (tıklama başına bir kez 66–83 ms'lik kare). Bu yüzden ayrıştırma şimdilik ana iş parçacığında.

Yöntem, ham sayılar ve uyarılar: [`docs/measurements.md`](docs/measurements.md) (İngilizce).

## Özellikler

- **Canlı izleme listesi:** 20 parite için fiyat, 24 saatlik değişim ve hacim; fiyat değişince satır yeşil/kırmızı yanıp söner.
- **Enstrüman seçimi:** satıra tıklayarak ya da ↑/↓/Home/End ile; detay paneli ve emir defteri seçimi izler.
- **Canlı emir defteri:** her taraf için en iyi 10 seviye, derinlik çubukları, bps cinsinden spread; seçim
  değişince, bağlantı kopunca veya bozuk mesajda yeniden senkronize olur. Yalnızca gerçek veri; `?book=0` ölçüm için kapatır.
- **Detay paneli:** fiyat, 24 saatlik değişim ve son ~25 saatin SVG fiyat çizgisi (Coinbase REST'ten 5 dakikalık
  kapanışlar); son nokta canlı akışla güncellenir. Yükleniyor, hata (tekrar dene), boş veri ve simülatör durumları var.
- **Bayat veri etiketlenir:** bağlantı koptuğunda fiyatlar soluklaşır ve yaşları yazılır; ekrandakinden eski tick'ler
  atılır, böylece yeniden bağlanınca eski ve yeni akış karışmaz; grafik kopmadan sonra boşluğu doldurmak için yenilenir.
- **Simülatör:** 10–1000 mesaj/sn hız ayarı; Coinbase ile simülatör arasında çalışırken geçiş.
- **Otomatik yeniden bağlanma:** üstel geri çekilme + jitter, sessiz bağlantı bekçisi (watchdog), yeniden abonelik,
  bağlantı zaman aşımı; rozet geri sayım gösterir.
- **Performans paneli:** mesaj/sn, gecikme (ort./p95/maks.), FPS, ana iş parçacığı %, satır render/sn,
  mesaj başına render; birleştirilen, bozuk ve sırası bozuk mesaj sayıları. `window.__tickstreamPerf.history` ile de okunur.

## Mimari (kısaca)

1. **Kaynaklar** (Coinbase ya da simülatör) ham veriyi tek tip bir `Tick`'e çevirir; arayüz yalnızca `TickSource`
   arayüzünü bilir.
2. **`TickBuffer`** her parite için yalnızca en son tick'i tutar ve tek bir `requestAnimationFrame` planlar.
3. Tarayıcı çizmeden hemen önce toplu veri **`applyTicks`** ile store'a **tek seferde** yazılır; değişmeyen satırlar
   aynı nesne kimliğini korur.
4. Her **satır** yalnızca kendi paritesine abonedir; değişmeyen satır render edilmez.
5. **Emir defteri** kendi soketini kullanır (`level2_batch` + `heartbeat`); tüm seviyeler sıralı dizilerde tutulur,
   panel yalnızca görünen ilk 10 seviye değiştiğinde çizilir.
6. **Detay paneli** geçmişi Coinbase REST'ten alır (CORS'a izin veriyor), son noktayı canlı fiyatla günceller.

Şema ve dosya yapısı için [İngilizce README](README.md#architecture).

## Öne çıkan kararlar

- **Sınırda ayrıştır, asla hata fırlatma:** bozuk mesajlar reddedilir ve sayılır; içeride kimse kötü veriye karşı savunma yapmaz.
- **Birleştir + kare başına bir kez güncelle:** ekran saniyede ~60 durum gösterebilir; ara değerler hiç çizilmez
  (son fiyat listesi için doğru, işlem işlem geçmiş için yanlış olurdu).
- **Naif sürümü kayırmayan simülatör:** her mesaj ayrı bir görev olarak gelir, böylece React'in otomatik toplu güncellemesi naif sürümü olduğundan iyi göstermez.
- **Yeniden bağlanma ayrı ve test edilebilir bir durum makinesi:** eşit jitter'lı geri çekilme; deneme sayacı `open`'da değil
  ilk *mesajda* sıfırlanır; kurucu hata fırlatsa bile (örneğin CSP) yeniden dener.
- **Emir defteri için `level2_batch`:** `level2` kanalı artık kimlik doğrulama istiyor; `level2_batch` herkese açık ve demo ücretsiz kalıyor.
- **Veri canlı değilse söyle:** bayatlık bağlantı düzeyinde ölçülür (az işlem gören bir parite bayat değildir, sadece sessizdir);
  hata durumunda grafik sıfırlarla doldurulmaz, gerçek hata gösterilir.
- **Ölçümü React'in dışında tut:** sayaçlar React state'inde olsaydı, ölçmek render'a sebep olurdu.

Her kararın gerekçesi ve bedeli: [İngilizce README](README.md#design-decisions).

## Ne öğrendik (kısaca)

1. **Naif sürüm hızlı dizüstünde "çalışıyordu":** FPS de gecikme de sorunu göstermedi; ana iş parçacığı metriği eklenince boşa harcanan iş ortaya çıktı.
2. **İlk ölçüm, optimizasyonun gecikmeyi kötüleştirdiğini söyledi:** hata kodda değil, ölçüm aracındaydı (bitiş noktası bir kare geç sayılıyordu).
3. **Aynı kod bir saat arayla çok farklı ölçüldü:** bu yüzden sürümler hep aynı oturumda, dönüşümlü ölçülüyor ve aralık raporlanıyor.
4. **Ders kitabı çözümü önce ters tepti:** opacity'ye geçmek 80 katmanla yavaşlattı; katman sayısını 20'ye indirmek çözdü.

## Yerelde çalıştırma

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 168 birim testi (Vitest)
npm run test:live    # isteğe bağlı: emir defterini canlı Coinbase ile karşılaştırır (ağ gerekir)
npm run typecheck && npm run lint
npm run build && npm start
```

## Sınırlamalar ve sonraki adımlar

- 6× CPU'da BTC emir defterine geçiş bir kez 66–83 ms'lik kare kaybettiriyor; snapshot ayrıştırması bir Web Worker'a taşınabilir.
- Coinbase gecikmesi `onmessage`'dan ölçülüyor; ağ ve tarayıcı içi bekleme görünmüyor. Bu yüzden önce/sonra karşılaştırması simülatörle yapıldı.
- 20 satır sanallaştırma gerektirmez; binlerce satır gerektirirdi.
- İzleme listesinin genel 10 saniyelik bekçisi, emir defterinin kullandığı `heartbeat` kanalıyla daha sıkı hâle getirilebilir.
