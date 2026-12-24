# wasl · وصل

**A code that carries the text between two devices.**

Type or paste on one device, get six characters, type them on the other device. No account, nothing to install, no app to pair.

**[Open wasl](https://bilalmesk.github.io/wasl/)**

![wasl](docs/screenshot.png)

## Using it

**Phone to PC, or PC to phone:**
1. Type or paste the thing on the first device.
2. Press **Get a code**. Six characters appear, like `RGJY9C`.
3. Type those six on the other device and press **Open**. The text is there, with one button: **Copy text**.

**PC to phone with no typing at all:** press **QR** next to the code, point the phone camera at the screen, the page opens with the text already there.

![the other device](docs/screenshot-read.png)

The code works for 12 hours, then it is gone from the relay.

## On the phone

Open the link once and add it to the home screen: in Chrome, the menu, then **Install app** or **Add to Home screen**; on an iPhone, Share, then **Add to Home Screen**. It then opens full screen with no address bar, and the shell stays on the device so it opens instantly and still opens with no connection.

## Why a code and not a link

The things people need to move between their own devices are usually long URLs, and URLs are case sensitive. Typing one on a phone is not possible. Sending a link to yourself needs a chat app on both devices and a reason to trust it. Six characters from a small alphabet can be typed, read out loud, or copied by eye from a screen.

## How it works

1. The page compresses the text (`deflate-raw`) and encrypts it with AES-GCM. The key is derived from the code itself: PBKDF2-SHA256, 310,000 rounds.
2. The ciphertext is published to a public [ntfy](https://ntfy.sh) instance under a topic named after the code.
3. The other device polls the same topic, decrypts, and shows the text.
4. The relay drops it after 12 hours. Nothing else is stored anywhere.

Everything runs in the page. There is no build step and no backend of its own.

## What the encryption does and does not protect

**It protects** the text from the relay and from anyone reading the relay's traffic. They hold ciphertext and nothing else.

**It does not protect** against someone who has the code. The code is the key. Share it the way you would share the text itself.

Someone who has the ciphertext and guesses the code can also attack it offline. That is the reason for the length below.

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

No relay at all: the text rides inside the link's fragment, compressed. Nothing is sent anywhere, and the link works forever. The cost is length.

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

Then set `WORKER` in `relay.js` to the URL it prints and push. Codes then live in your own KV for 12 hours and nowhere else.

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

## License

MIT, Bilal Meskine.
