// Yerleşik not şablonları (Yeni not formunda "Şablon" seçicisi). Değişkenler `{{başlık}}` `{{tarih}}` NotesView'daki applyTemplateVariables ile doldurulur.
// Görev satırları kasıtlı olarak kısa tutulur ve boş bırakılmaz (boş görev kartı oluşmasın). Araştırma notu `#proje` etiketi TAŞIMAZ: not bir proje değil, projeye aittir.

export interface NoteTemplate { id: string; name: string; hint: string; body: string }

export const NOTE_TEMPLATES: NoteTemplate[] = [
  {
    id: 'faz', name: 'Faz planı (yol haritası)', hint: 'Evreler ve görevler; üstteki Plan düğmesiyle kart görünümü',
    body: `# {{başlık}}

> Yol haritası: her \`##\` başlığı bir evre kartı olur. Görmek için araç çubuğundaki **Plan** düğmesine basın.
> İşaretler: \`[ ]\` yapılacak · \`[/]\` sırada · \`[x]\` bitti · \`[~]\` beklemede

## Faz 0 · Zemin
- [ ] İlk iş: kapsamı yaz
- [ ] Ortam ve erişimleri hazırla

## Faz 1 · Çekirdek
- [ ] İlk çalışan sürüm
- [ ] Temel testler

## Faz 2 · Yayın
- [ ] Geri bildirim topla
- [ ] Sürüm notlarını yaz

## Beklemeye aldıklarımız
- [~] Şimdilik durdurulan iş
`,
  },
  {
    id: 'arastirma', name: 'Araştırma notu', hint: 'Soru, bulgular, kaynaklar, sonuç (proje sayılmaz)',
    body: `# Araştırma: {{başlık}}

#araştırma
Tarih: {{tarih}}

## Soru
Neyi öğrenmeye çalışıyoruz, neden?

## Kısa cevap
(Bulgulardan sonra tek paragrafla yaz.)

## Bulgular
-

## Kaynaklar
-

## Sonuç ve sonraki adım
- 
`,
  },
  {
    id: 'toplanti', name: 'Toplantı notu', hint: 'Katılımcılar, gündem, kararlar, aksiyonlar',
    body: `# Toplantı: {{başlık}}

#toplantı
Tarih: {{tarih}}
Katılımcılar:

## Gündem
1.

## Notlar
-

## Kararlar
-

## Aksiyonlar
- (iş çıkarsa "- [ ] kim: ne" biçiminde yazın; her görev panoda kart olur)
`,
  },
  {
    id: 'karar', name: 'Karar kaydı', hint: 'Bağlam, seçenekler, karar, gerekçe, sonuçlar',
    body: `# Karar: {{başlık}}

#karar
Tarih: {{tarih}}
Durum: önerildi

## Bağlam
Hangi problem, hangi kısıtlar?

## Seçenekler
1. **A** — artı: · eksi:
2. **B** — artı: · eksi:

## Karar
Seçilen seçenek ve tek cümlelik özeti.

## Gerekçe
-

## Sonuçlar
- 
`,
  },
  {
    id: 'haftalik', name: 'Haftalık plan', hint: 'Hedefler, gün gün görevler, hafta sonu değerlendirme',
    body: `# Haftalık plan: {{başlık}}

#haftalık
Hafta başı: {{tarih}}

## Bu haftanın hedefleri
- (görev eklemek için "- [ ] iş" yazın; her görev panoda kart olur)

## Pazartesi
- 

## Salı
- 

## Çarşamba
- 

## Perşembe
- 

## Cuma
- 

## Hafta sonu değerlendirme
- Ne iyi gitti:
- Neyi değiştireceğim:
`,
  },
  {
    id: 'ders', name: 'Ders çalışma planı', hint: 'Konu, hedef, çalışma planı, ezber kartları, özet',
    body: `# Ders planı: {{başlık}}

#ders
Başlangıç: {{tarih}}

## Hedef
Bu konuyu bitirince neyi yapabiliyor olacağım?

## Kaynaklar
-

## Çalışma planı
- [ ] 1. oturum: konuya genel bakış
- [ ] 2. oturum: örnekler ve alıştırmalar
- [ ] 3. oturum: tekrar ve test

## Ezber kartları
Kart eklemek için bir satıra köşeli parantez içinde card, iki nokta, soru, çift dikey çizgi ve cevap yazın (Ezber ekranı bunları kendiliğinden toplar).

## Özet
Kendi cümlelerimle:
`,
  },
];

export const noteTemplateById = (id: string): NoteTemplate | undefined => NOTE_TEMPLATES.find(t => t.id === id);

/** Yeni projeye eklenen faz planı iskeleti: şablonun başlık satırı olmadan (başlık ve #proje etiketini proje oluşturma yazar). */
export const FAZ_PLAN_SKELETON = (NOTE_TEMPLATES[0].body.replace(/^# .*\n+/, '')).trim() + '\n';
