# Lead bot: egasi uchun checklist

Saytdagi ariza formasi arizani Google Sheets'ga yozadi va Telegram guruhga yuboradi. Admin guruhda tugmalar bilan bosqichni belgilaydi. Quyidagi qadamlarni tartib bilan bajaring.

**Umumiy tartib:** 1–5-qadamlar (akkauntlar va sozlamalar) → 6-qadamda `setup-sheet` → preview'da formani sinash → PR'ni merge qilish → 6-qadamda `setup-webhook` → 7- va 8-qadamlardagi tekshiruvlar → Instagram bio link.

**Eng muhim qoida:** token, key va secret'larni hech kimga yubormang, screenshot qilmang, chatga va GitHub'ga yozmang. Repo ochiq (public): unga tushgan narsani hamma ko'radi.

---

## 1. Telegram bot yaratish

1. Telegram'da `@BotFather` ni oching (ko'k galochkali).
2. `/newbot` yuboring, bot nomi va username'ini kiriting (username `bot` bilan tugaydi).
3. BotFather bergan **token**ni parol menejeriga saqlang. Bu `TELEGRAM_BOT_TOKEN`.
4. `/setprivacy` yuboring → botingizni tanlang → **Disable**. Shunda bot guruhdagi buyruqlarni ko'radi.

Token birovning qo'liga tushsa: BotFather'da `/revoke` qiling, yangi token'ni Vercel'ga yozing (4-qadam), Redeploy qiling va `setup-webhook` ni qayta ishga tushiring (6-qadam).

## 2. Yopiq guruh va chat id

1. Yangi **private** guruh oching: unda faqat siz va admin bo'lsin.
2. Botni guruhga qo'shing va uni **admin** qiling. (Agar bot privacy o'chirilishidan oldin qo'shilgan bo'lsa, guruhdan chiqarib, qayta qo'shing.)
3. Guruhga biror xabar yozing, masalan `salom`.
4. O'z kompyuteringizda brauzerning **private (incognito)** oynasini ochib, shu manzilga kiring (`<TOKEN>` o'rniga token'ingizni qo'ying):

   `https://api.telegram.org/bot<TOKEN>/getUpdates`

5. Javobdan `"chat":{"id":-1001234567890, ...}` qismini toping. Bu **manfiy son** (minus bilan) `TELEGRAM_CHAT_ID` bo'ladi.
6. Javob bo'sh bo'lsa (`"result":[]`), guruhga yana xabar yozib, sahifani yangilang.
7. Oynani yoping.

**Bu sahifani hech kimga ko'rsatmang va yubormang:** uning manzilida bot token'i turibdi.

Eslatma: webhook o'rnatilgandan keyin bu manzil `409 Conflict` beradi, bu normal. Guruh keyinchalik supergroup'ga aylansa, chat id o'zgaradi: yangisini Vercel'ga yozib, Redeploy qiling.

## 3. Google: service account va jadval

1. <https://console.cloud.google.com> da yangi **project** yarating.
2. **APIs & Services → Library** → `Google Sheets API` ni toping → **Enable**.
3. **IAM & Admin → Service Accounts → Create service account**. Nom bering, rol berish shart emas.
4. Yaratilgan account'ni oching → **Keys → Add key → Create new key → JSON**. Fayl kompyuteringizga yuklanadi.
   - Bu fayl parol bilan teng. Uni hech kimga yubormang va `cyberKids` papkasiga **qo'ymang**. Ishlar tugagach, faylni o'chiring (kerak bo'lsa yangi key yaratasiz).
5. <https://sheets.google.com> da yangi **bo'sh** jadval yarating.
6. **Share** tugmasi → JSON fayldagi `client_email` manzilini yozing → **Editor** bering. Jadval faqat siz, admin va shu service account bilan ulashiladi. **"Anyone with the link" ni hech qachon yoqmang.**
7. Jadval URL'idan **sheet id**ni ko'chiring: `https://docs.google.com/spreadsheets/d/`**`SHU_QISM`**`/edit`.

## 4. Vercel: Environment Variables

Vercel → loyiha → **Settings → Environment Variables**. 8 ta nomni aynan shunday yozing, har birida **Production** va **Preview** ni belgilang. Qiymatlarni qo'shtirnoqsiz, boshida va oxirida bo'sh joysiz kiriting.

| Nomi | Qiymati qayerdan |
|---|---|
| `TELEGRAM_BOT_TOKEN` | 1-qadamdagi token |
| `TELEGRAM_CHAT_ID` | 2-qadamdagi manfiy son |
| `TELEGRAM_WEBHOOK_SECRET` | o'zingiz yaratasiz (pastda) |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | JSON fayldagi `client_email` |
| `GOOGLE_PRIVATE_KEY` | JSON fayldagi `private_key` |
| `GOOGLE_SHEET_ID` | 3-qadamdagi sheet id |
| `CRON_SECRET` | o'zingiz yaratasiz (pastda) |
| `STATS_TOKEN` | o'zingiz yaratasiz (pastda) |

**Uzun tasodifiy secret yaratish:** Terminal'da quyidagi buyruqni **3 marta** ishga tushiring va har bir natijani alohida secret'ga ishlating (uchalasi har xil bo'lsin):

```bash
openssl rand -hex 32
```

`TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET` va `STATS_TOKEN` ni parol menejeriga ham saqlang: ular keyingi qadamlarda kerak bo'ladi.

**`GOOGLE_PRIVATE_KEY`:** JSON fayldagi `private_key` qo'shtirnoqlari **ichidagi** matnni to'liq ko'chiring (`-----BEGIN PRIVATE KEY-----` dan `-----END PRIVATE KEY-----\n` gacha). Bir qatorda `\n` belgilari bilan turishi normal, ularni o'zgartirmang.

Sakkiztasining hammasi kerak: bittasi yo'q bo'lsa ham forma ishlamaydi. O'zgaruvchi qo'shsangiz yoki o'zgartirsangiz, **Deployments → ⋯ → Redeploy** qiling, aks holda yangi qiymat kuchga kirmaydi.

## 5. GitHub: `CRON_SECRET`

GitHub → `JaloliddinCoder/cyberKids` → **Settings → Secrets and variables → Actions → New repository secret**.

- Name: `CRON_SECRET`
- Secret: Vercel'dagi `CRON_SECRET` bilan **aynan bir xil** qiymat.

## 6. Ikkita script'ni ishga tushirish

Kerak bo'ladi: [Node.js 24 LTS](https://nodejs.org) va `cyberKids` repo'ning kompyuteringizdagi nusxasi.

Terminal oching va `cyberKids` papkasiga kiring. Merge'dan **oldin** `feat/lead-bot` branch'ida ishlaysiz:

```bash
git fetch origin
git checkout feat/lead-bot
npm ci
```

Merge'dan **keyin** esa: `git checkout main`, so'ng `git pull`.

Quyida `<...>` turgan joylarga o'z qiymatlaringizni yozing (qo'shtirnoqlar qoladi, `<` va `>` olib tashlanadi). `unset HISTFILE` qatori shu oynada yozgan secret'laringiz terminal tarixiga saqlanmasligi uchun kerak, uni **birinchi** bo'lib bajaring.

### 6.1. Jadvalni tayyorlash (preview'ni sinashdan oldin)

```bash
unset HISTFILE
export GOOGLE_SERVICE_ACCOUNT_EMAIL='<client_email>'
export GOOGLE_PRIVATE_KEY='<private_key, bir qatorda \n bilan>'
export GOOGLE_SHEET_ID='<sheet id>'
node scripts/setup-sheet.mjs
```

`ok` chiqsa, jadvalda `Arizalar` va `Tarix` tab'lari paydo bo'ladi. Qayta ishga tushirsa ham zarar qilmaydi.

| Xato | Nima qilish kerak |
|---|---|
| `error: missing ...` | shu nomli `export` qatori kiritilmagan |
| `error: auth` | email yoki private key noto'g'ri ko'chirilgan |
| `error: HTTP 403` | jadval service account'ga Editor qilib ulashilmagan yoki Sheets API yoqilmagan |
| `error: HTTP 404` | sheet id noto'g'ri |
| `error: header_mismatch` | jadvalda boshqa ma'lumot bor, yangi bo'sh jadval oching |
| `error: network` | internetni tekshirib, qayta ishga tushiring |

### 6.2. Webhook'ni ulash (faqat merge'dan keyin)

```bash
unset HISTFILE
export TELEGRAM_BOT_TOKEN='<bot token>'
export TELEGRAM_WEBHOOK_SECRET='<webhook secret, Vercel bilan bir xil>'
node scripts/setup-webhook.mjs --url https://www.cyberkids.uz/api/telegram
```

`ok` chiqsa, tayyor. `Unauthorized` yoki `Not Found` chiqsa, token noto'g'ri.

**Ikkala script'dan keyin ham terminal oynasini yoping:** shunda `export` qilingan qiymatlar xotiradan o'chadi.

## 7. Preview va production

**Preview (merge'dan oldin): faqat forma sinaladi.** Vercel preview link'larni default bo'yicha himoyalaydi, shuning uchun Telegram preview'ga ulana olmaydi.

1. 4-qadamdan keyin preview'ni **Redeploy** qiling.
2. PR sahifasidagi Vercel izohidan preview link'ni oching (Vercel'ga kirgan brauzerda).
3. Formani **o'z raqamingiz** va `Test` ismi bilan yuboring. Shoshmang: 3 soniyadan tez yuborilgan forma bot deb hisoblanadi ("Rahmat" chiqadi, lekin ariza saqlanmaydi).
4. Kutiladi: "Rahmat!" xabari, guruhda ariza kartasi, `Arizalar` tab'ida `id` ustuni to'ldirilgan yangi qator.
5. Preview'da karta tugmalari **ishlamaydi**, bu normal.

Forma xato bersa: Vercel o'zgaruvchilari, Redeploy va 6.1-qadamni tekshiring. "Rahmat!" chiqib, guruhga karta kelmasa: `TELEGRAM_BOT_TOKEN` yoki `TELEGRAM_CHAT_ID` noto'g'ri yoki bot guruhda yo'q.

**Production (merge'dan keyin darhol):**

1. PR'ni merge qiling va Vercel'da production deploy **Ready** bo'lishini kuting.
2. 6.2-qadamni bajaring (webhook `https://www.cyberkids.uz/api/telegram`).
3. GitHub → **Actions → remind → Run workflow**. Yashil belgi chiqishi kerak. (Bu tugma faqat merge'dan keyin ko'rinadi.)
   - Qizil bo'lib, log'da `401` chiqsa: GitHub va Vercel'dagi `CRON_SECRET` har xil (yoki Redeploy qilinmagan).
   - `500` chiqsa: Vercel'dagi o'zgaruvchilar yoki jadvalda muammo, Vercel → Logs'ni ko'ring.

**Bilib qo'ying:**

- `remind` har 15 daqiqada ishlaydi, lekin GitHub uni 5–15 daqiqa (ba'zan ko'proq) kechiktirishi mumkin.
- Ochiq repo'da **60 kun davomida hech qanday o'zgarish bo'lmasa**, GitHub jadval bo'yicha ishga tushirishni o'chirib qo'yadi va eslatmalar to'xtaydi. Oyiga bir marta **Actions → remind** sahifasini tekshiring. O'chirilgan bo'lsa, **Enable workflow** tugmasini bosing.

## 8. Test checklist (production'da)

- [ ] Saytdan `Test` ismi va o'z raqamingiz bilan ariza yuborildi, karta guruhga keldi (raqam ilgari ishlatilgan bo'lsa, `⚠️ Bu raqam ... ham yozilgan` qatori chiqadi).
- [ ] Har bir tugma bosildi: **Qo'ng'iroq qilindi**, **Sinov darsiga yozildi**, **Keldi**, **O'qishga yozildi**, **Rad**. Har safar kartada `Holat: ...` qatori o'zgardi.
- [ ] `/yordam`: buyruqlar ro'yxati chiqdi.
- [ ] `/yangi Test +998 90 123 45 67 instagram` (o'z raqamingiz bilan): karta "Qo'ng'iroq qilindi" holatida keldi. Manba so'zlari: `instagram`, `telegram`, `tanish`, `google`, `boshqa`.
- [ ] `/holat`: bosqichlar bo'yicha sonlar chiqdi.
- [ ] `/bugun`: bugungi arizalar va o'zgarishlar chiqdi.
- [ ] **Eslatma:** `/yangi Test2 <o'z raqamingiz> qayta` yuboring va tugma bosmang. Eslatma 2 ish soatidan keyin keladi (ish vaqti: dushanba–shanba, 09:00–22:00). Kutmaslik uchun 2 soat o'tgach **Run workflow** bosing: `⏰ #... Test2 — 2 soatdan beri qo'ng'iroq qilinmadi` kelishi kerak.
- [ ] **Forma xato yo'li:** telefonda saytni oching, formani to'ldiring, **airplane mode** yoqing, "Yuborish" ni bosing. Xato xabari va telefon raqami chiqishi, yozganlaringiz o'chmasligi kerak.
- [ ] **`/api/stats`:** Terminal'da (`to` sanasining o'zi hisobga kirmaydi):

  ```bash
  unset HISTFILE
  export STATS_TOKEN='<stats token>'
  curl -H "Authorization: Bearer $STATS_TOKEN" "https://www.cyberkids.uz/api/stats?from=2026-12-01&to=2027-02-01"
  ```

  Javobda faqat sonlar bo'lishi kerak, ism va telefon raqami **bo'lmasligi** kerak. Keyin terminalni yoping.
- [ ] Sinov arizalari **✖️ Rad** qilindi (jadvaldan o'chirmang).

## 9. Jadval (`Arizalar`) qoidalari

- `Arizalar` qatorlarini **qo'lda tahrirlamang, o'chirmang va saralamang (sort)**. Bot qatorlarga tayanadi: qator o'chirilsa, keyingi arizalarning raqami takrorlanib qolishi mumkin.
- Saralash va qidirish uchun **filter view** ishlating: **Data → Create filter view**.
- Ustunlar va tab nomlarini o'zgartirmang. O'z qaydlaringiz uchun alohida tab oching.
- Jadval faqat ikkingiz va service account bilan ulashiladi. Ota-onalarning raqamlarini boshqa joyga ko'chirmang.

## 10. Instagram bio link

Instagram → profil → **Edit profile → Links** ga shuni qo'ying:

`https://cyberkids.uz/?utm_source=instagram&utm_medium=bio`

Shunda bio'dan kelgan arizalar hisobotda ajralib turadi. Buni production tekshiruvlari o'tgandan keyin qiling.

## 11. Cyberkids bilan aniqlashtiriladigan telefon raqami

Saytda ikki xil raqam bor:

- ko'rinadigan raqam: `+998 95 868 72 02`;
- sayt pastidagi (footer) link bosilganda esa **boshqa** raqamga qo'ng'iroq ketadi: `+998 99 349 22 22`.

Forma xato bergandagi raqam hozir `+998 95 868 72 02` (`js/lead-form.js` dagi `FALLBACK_PHONE`). Cyberkids'dan qaysi raqam to'g'riligini so'rang va kerak bo'lsa dasturchiga o'zgartirishni ayting.
