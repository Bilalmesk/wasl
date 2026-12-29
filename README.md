# wasl · وصل

**Send text, links, or an image between two devices.**

Type or paste on one device, get a transfer code, type them on the other device. No account, nothing to install, no app to pair.

**[Open wasl](https://bilalmesk.github.io/wasl/)**

![wasl](docs/screenshot.png)

## Using it

**Phone to PC, or PC to phone:**
1. Type or paste the thing on the first device.
2. Press **Get a code**. Six characters appear, like `RGJY9C`.
3. Type those six on the other device and press **Open**. The text is there, with **Copy text**. Web links are clickable but never opened automatically; spaces, newlines and Arabic text are preserved.

**PC to phone with no typing at all:** press **QR** next to the code, point the phone camera at the screen, the page opens with the text already there.

![the other device](docs/screenshot-read.png)

The text code works for 12 hours, then it is gone from the relay.

## Share an image

1. Tap **Add image**, paste a screenshot, or drop one PNG, JPEG, GIF, or WebP (up to **2 MiB**). The preview stays on your device until you ask to share. Add an optional plain-text caption or link (up to 16 KiB).
2. Press **Get a code**. On the other device enter the **18-character image code**, or scan its QR. **Link** gives a short, relay-backed link you can copy instead; it is not a permanent image link.
3. The receiver sees the picture in place, can follow a caption link, or press **Download image** for the original bytes. There is no resizing or automatic metadata stripping. A camera photo can contain location metadata: remove that before sharing if appropriate.

Wasl encrypts the original image, filename, caption, and expiry using the browser's Web Crypto API. Only opaque encrypted bytes and a separate derived topic identifier go to the existing relay. Image links carry the code in their fragment. Anyone holding the code or link can open the image; copying it into another app discloses it to that app. Relays can see traffic metadata, including time and size. An image is available for **at most 3 hours**, possibly less under the relay's file policy, not the 12 hours used for legacy text codes. Expires means Wasl no longer offers the download; it cannot erase copies a recipient saved. If the relay refuses an image, nothing is substituted with a plaintext URL. No external URL in received text is fetched for a preview.

## On the phone

Open the link once and add it to the home screen: in Chrome, the menu, then **Install app** or **Add to Home screen**; on an iPhone, Share, then **Add to Home Screen**. It then opens full screen with no address bar, and the shell stays on the device so it opens instantly and still opens with no connection.

## Why a code and not a link

The things people need to move between their own devices are usually long URLs, and URLs are case sensitive. Typing one on a phone is not possible. Sending a link to yourself needs a chat app on both devices and a reason to trust it. Six characters from a small alphabet can be typed, read out loud, or copied by eye from a screen.

## How it works

1. The page compresses the text (`deflate-raw`) and encrypts it with AES-GCM. The key is derived from the code itself: PBKDF2-SHA256, 310,000 rounds.
2. The ciphertext is published to a public [ntfy](https://ntfy.sh) instance under a topic named after the text code (image transfers use a separate derived topic).
3. The other device polls the same topic, decrypts, and shows the text.
4. The relay drops it after 12 hours. Nothing else is stored anywhere.

Everything runs in the page. There is no build step and no backend of its own.

## What the encryption does and does not protect

Legacy six-character text codes encrypt the body, but the topic includes the same code used to unlock it. The relay operator can therefore read a legacy text transfer. Use direct fragment links for text you do not want stored on the relay, and share any link only with the intended recipient. Direct fragment links encode content; they are not password-protected.

Image transfers are separate: an 18-character random code is never used as the public topic. Wasl uses PBKDF2-SHA256 with an image-specific salt and derives separate key and address material, then encrypts with AES-GCM and a fresh IV. Neither original filenames nor image bytes are sent in the clear.

## The code

Six characters from a 27-character alphabet:

```
2346789ACDEFGHJKMNPQRTVWXYZ
```

No `0` `O`, no `1` `I` `L`, no `5` `S`, no `B` `8`. Read out loud and typed back, a code stays the same code. Lowercase is accepted; the page uppercases it.

27⁶ is 387 million codes. Four digits would have been 10,000, which a script walks through in minutes, and the code is the only thing standing between a stranger and the text. Six from this alphabet is still six keystrokes.

## Limits

- **Size.** The relay takes 4 KB per message, so about 3 KB of text after compression. A long URL is fine. A document is not. The page says so instead of failing silently.
- **The public relay is shared.** It is rate limited, and it is somebody else's server. If it is busy the page says the relay did not answer; try again, or use the link. If you want this on your own account, see below.
- **12 hours.** After that the code is dead and the text is gone from the relay.

## Link mode and QR

For **text** there is no relay at all: the text rides inside the link's fragment, compressed. Nothing is sent anywhere, and the link works forever. The cost is length.

| text | link |
| --- | --- |
| a sentence (44 characters) | 90 characters |
| a paragraph (800 characters, English) | 669 characters |
| the same paragraph in Arabic | 745 characters |
| 3000 characters | about 2000 characters |

The fragment is never sent to a server, so GitHub never sees what you share. Long links do get broken by some chat apps; the page warns past 8000 characters.

## Make it yours

The default relay is a public ntfy instance. To hold the codes on your own account instead, there is a Cloudflare Worker in `worker/`. The free tier is 100,000 reads and 1,000 writes a day and needs no card.

```
cd worker
npx wrangler login
npx wrangler kv namespace create WASL     # paste the id into wrangler.toml
npx wrangler deploy
```

Then set `WORKER` in `relay.js` to the URL it prints and push. Text codes then live in your own KV for 12 hours; encrypted images use a separate binary route and a 3-hour expiration. Upgrade the Worker before enabling it for images; Wasl will not silently use a public relay when a private Worker is configured.

## Running it

```
python3 -m http.server 8000     # then open http://localhost:8000
npm test                        # codec, code alphabet, QR round trip, worker
node test/relay-roundtrip.mjs   # live round trip through the relay
```

`test/shots.mjs` drives the real page in Chrome and writes screenshots to `shots/`.

## Files

| file | what it is |
| --- | --- |
| `index.html` | the page |
| `wasl.css` | all the styling, light and dark |
| `wasl.js` | the interface |
| `codec.js` | text to URL fragment and back |
| `relay.js` | codes, key derivation, the relay |
| `sw.js` | keeps the shell on the device so it opens instantly, and offline |
| `icons/` | home screen icons |
| `worker/` | optional self hosted relay |
| `vendor/qrcode.js` | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase, MIT, loaded only when you press QR |

## وصل

**رمز يحمل النص بين جهازين.**

اكتب أو ألصق النص على الجهاز الأول، اضغط «أنشئ رمزاً»، فيظهر رمز من ستة أحرف. اكتبه على الجهاز الثاني واضغط «افتح»، فيظهر النص مع زر واحد لنسخه. بلا حساب، وبلا شيء تثبّته.

الرمز يعمل 12 ساعة ثم يزول. النص مشفّر في الوسيط، ومفتاحه هو الرمز نفسه: من عنده الرمز عنده النص.

للواجهة العربية اضغط «العربية» في الأعلى، أو افتح الصفحة من جهاز لغته العربية.

للصور اضغط «إضافة صورة» أو ألصق لقطة شاشة، ثم «أنشئ رمزاً». رمز الصورة من ١٨ حرفاً، ويمكن مسح رمز QR بدلاً من كتابته. على الجهاز الآخر تظهر الصورة والنص المرافق وروابطه، ويمكن تنزيل الصورة بصيغتها الأصلية.

## Development checks

When changing the static app shell or its assets, run `npm run shell:hashes` and include the updated `sw.js` in the same commit. `npm test` verifies the static shell identities. `npm run test:shell:browser` runs the isolated service-worker and upgrade checks (set `CHROME` to your Chromium executable if needed).

## License

MIT, Bilal Meskine.
