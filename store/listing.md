# Chrome Web Store: what to paste where

## Store listing

**Category:** Entertainment (or Education)
**Language:** English. Add Indonesian as a second language if the dashboard offers it.

**Description (English)**

Understand the songs you love, not just the words.

Glance opens next to the lyrics on Genius and translates them the way a friend would explain them: natural, warm and easy to understand. It reads the whole song first, so jokes, slang and feelings are not translated word by word.

WHAT YOU CAN DO
• Translate a whole song in one click, into Indonesian and other languages
• Point at a line to see its partner light up on the other side
• Read what the slang and idioms really mean
• Select any lyric for a deeper explanation in Bahasa Indonesia and English
• Save expressions to My slang, your personal collection
• Open songs you already translated instantly

Glance takes its colours from the album cover, so every song looks different.

BEFORE YOU START
Glance uses Google's Gemini with your own API key. You can create one in Google AI Studio and paste it into Glance's settings. Google may charge for use beyond its free quota. You must be 18 or older.

PRIVACY
Song titles, lyrics, passages you select and their Genius annotations are sent to Google's Gemini API to be translated and explained. Your key, saved songs and slang are kept in your Chrome profile. Glance has no server, ads or tracking.

Glance is an independent project. It is not affiliated with or endorsed by Genius or Google.

**Description (Bahasa Indonesia)**

Pahami lagu favoritmu, bukan cuma kata-katanya.

Glance muncul di samping lirik di Genius dan menerjemahkannya seperti teman yang lagi cerita: natural, hangat, dan gampang dimengerti. Glance membaca seluruh lagu dulu, jadi candaan, slang, dan perasaannya nggak diterjemahkan kata per kata.

YANG BISA KAMU LAKUKAN
• Terjemahkan satu lagu penuh dengan sekali klik
• Arahkan kursor ke satu baris, dan pasangannya ikut menyala
• Pahami arti slang dan idiom yang sebenarnya
• Blok lirik mana pun untuk penjelasan lebih dalam, dalam Bahasa Indonesia dan Inggris
• Simpan ungkapan ke My slang, koleksi pribadimu
• Buka lagi lagu yang sudah diterjemahkan secara instan

Warna Glance mengikuti cover album, jadi setiap lagu terasa beda.

SEBELUM MULAI
Glance memakai Gemini dari Google dengan API key milikmu sendiri. Buat key di Google AI Studio, lalu tempel di pengaturan Glance. Google bisa mengenakan biaya untuk pemakaian di atas kuota gratis. Kamu harus berusia 18 tahun atau lebih.

PRIVASI
Judul lagu, lirik, bagian yang kamu blok, dan anotasi Genius-nya dikirim ke Gemini API milik Google untuk diterjemahkan dan dijelaskan. Key, lagu tersimpan, dan slang disimpan di profil Chrome kamu. Glance tidak punya server, iklan, atau pelacak.

Glance adalah proyek independen, tidak berafiliasi dengan atau didukung oleh Genius maupun Google.

**Pictures:** the extension icon is already in the zip. Upload `screenshot-1.png` to `screenshot-5.png`, `promo-small.png` (440×280) and `promo-marquee.png` (1400×560).

## Privacy

**Single purpose**

Translate and explain song lyrics on genius.com.

**Why `storage`**

Keeps the user's Gemini API key, language and model choice, translated songs and saved expressions in their Chrome profile, so they do not have to enter or translate them again.

**Why host access to `generativelanguage.googleapis.com`**

Sends the lyrics the user wants translated or explained to Google's Gemini API, with the user's own API key, and receives the result.

**Why the content script on `genius.com`**

Reads the lyrics on the song page, shows the translation drawer beside them, highlights matching lines, and reads the Genius annotation for a passage the user selects.

**Remote code:** No. All code is in the package. Gemini returns text only, which is never run.

**Data usage, tick:**
- Authentication information (the user's own API key)
- Website content (lyrics, selected passages and annotations)

Leave the others empty, and tick the three statements at the bottom (not sold, not used for unrelated purposes, not used for creditworthiness).

**Privacy policy address**

https://github.com/adeandreansyah/lyrics/blob/claude/keen-clarke-l4v105/PRIVACY.md

## Test instructions for the reviewer

1. Click the Glance icon to open its settings. Paste the Gemini API key below, tick "I agree" and click Save key.
2. Open any song page on https://genius.com and click Translate in the bottom right corner.
3. The drawer opens and translates the song. Hover a line to see its partner highlighted on the page.
4. Select a lyric to see an explanation. Click a bookmark to save an expression, then open the bookmark button at the top right to see the collection.

API key for testing: (create a separate key only for this, paste it here in the dashboard, and delete it after approval. Never put it in this file.)
