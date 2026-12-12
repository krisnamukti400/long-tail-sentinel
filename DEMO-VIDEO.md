# Long Tail Sentinel — Demo Video (max 5 min)

Disiapkan 2026-12-11 malam. Naskah + shot list, tinggal rekam layar dashboard
begitu demo live di Render sudah jalan. Bahasa video: Inggris (juri hackathon).
Durasi target: ~4 menit (batas 5 menit).

> Angka contoh di bawah dari run nyata 2026-12-11 11:09 WIB
> (`data/state.json`, poll #1: 200 token, 26 sinyal). Saat rekam, pakai angka
> segar dari dashboard live — jangan bacakan angka lama ini kalau sudah berubah.

## Naskah (narasi Inggris, ~4 menit)

### 0:00–0:30 — Masalah (tampil: dashboard, tab Signals)
"Solana long-tail tokens move fast — a coin can run 700% in a day and dump
before you even notice. Watching 200 tokens by hand is impossible. Long Tail
Sentinel is an agent that watches them for you, and — unlike a price chatbot —
it decides what to do about what it sees."

### 0:30–1:30 — Cara kerja (tampil: dashboard stats + decision log)
"Every five minutes the server polls CoinGecko — markets, trending, and new
listings — for the top 200 Solana tokens by volume. It detects six signal
types: price breakouts, volume spikes, extreme turnover, dump warnings,
trending entries, and new listings. Each signal is scored 0–100 with its
evidence attached, and written into a decision log you can audit."

### 1:30–3:00 — Contoh nyata (tampil: kartu sinyal PUNCH & POPPY)
"In the last live run it scanned 200 tokens and found 26 signals. PUNCH:
up 765% in 24 hours, $14M volume — 2.9× its entire market cap changing hands
in a day, score 100. POPPY: up 160%, turnover 3.2× its market cap, score 100.
For each one the agent writes a brief — what happened, why it matters, what
to check next — and drafts a paper-trade plan: entry, target, stop, $100
notional."

### 3:00–3:40 — Batas aman (tampil: kartu paper plan, sorot "PAPER ONLY")
"Everything is paper only. The plan always requires human approval. This
agent never connects a wallet, never signs a transaction, never places an
order. It also runs on the free CoinGecko tier — no key needed; the Analyst
key only raises the rate limit and unlocks the new-listings endpoint."

### 3:40–4:00 — Penutup (tampil: repo GitHub + URL demo live)
"Live demo at [URL Render], code at github.com/krisnamukti400/long-tail-sentinel.
Built for the CoinGecko API Hackathon, AI Agents track."

## Shot list (rekam layar, 1080p)

1. Dashboard penuh, scroll pelan: stats → Signals → Trending → Decision log.
2. Klik/zoom kartu PUNCH, lalu POPPY — brief + paper plan terlihat jelas.
3. Tampilkan `/api/status` (JSON) sebentar — bukti data dari server, bukan mock.
4. Tampilkan README di GitHub (arsitektur + "Paper trading — read this").
5. Jangan tampilkan API key di mana pun — key hanya env var di server.

## Checklist submit (target aman: 15 Des 23:59 UTC = 16 Des 06:59 WIB)

- [x] Repo publik live: github.com/krisnamukti400/long-tail-sentinel (Sentinel v1, 2 commit)
- [x] API key CoinGecko Analyst tiba 11 Des 18:33 WIB, aktif s.d. 31 Des 2026 (jangan masuk repo)
- [ ] Deploy demo live di Render — tertahan kartu (user isi kartu sendiri di Chrome, 11 Des)
- [ ] Video demo ini (maks 5 menit) — naskah di file ini, rekam setelah deploy live
- [ ] Isi + kirim form submit hackathon sebelum 15 Des 23:59 UTC
