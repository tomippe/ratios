# RATIOS 紹介ページ設定

- WordPress 投稿 ID: **2810**
- アイコンメディア ID: **2811**
- KV メディア ID: **2812**
- スクリーンショットメディア ID: **2815**
- URL: https://apps.tomippe.jp/ratios/
- アプリ本体: https://apps.tomippe.jp/ratios/run/
- favicon: 紹介ページと本体で同じ 512×512 `favicon.png` を使う

## ACF

| フィールド | 値 |
|---|---|
| app-cp | 上の比と、下のどれかひとつで決まる<br>合計もスケールも、同じ画面で |
| platform | `["web"]` |
| app-weburl | `https://apps.tomippe.jp/ratios/run/` |
| app-webdesc | `Web / PWA<br>日本語` |
| app-keycolor | `#6A5D2F` |
| app-kvbg | `docs/kv-bg.jpg` |
| app-icon | `docs/icon.png` |
| app-ss01 | `docs/screenshot.png`（スマホ幅 390px で撮影） |
| app-ss01width | **500** |
| app-ss01radius | **ON**（角丸） |
| app-kvbgaddcss | no-repeat / center / cover / `background-color: rgba(106, 93, 47, 0.3) !important` / multiply（キーブラウン #6A5D2F を乗算30%） |

## 本文

<p>比の計算は、a : b = c : ? のように、空いているひとつを求めるものが多いです。けれど実際には、合計を知りたいことも、合計から各項を出したいことも、倍率だけ変えたいこともあります。</p>

<p>RATIOS(レシオス) は、上の比を入れたうえで、下の項・下の合計・スケールのどれかひとつを入れると、残りが決まる計算機です。上の合計は自動で出ます。</p>

<p>項は2つから10まで増やせます。整数、小数、分数が使え、スケールはつまみでも変えられます。</p>

<p>最後の数字はブラウザに残るので、次に開いたときも続きから使えます。</p>

## バージョン履歴

初回は紹介ページ作成。Web アプリなので版は a.b.c。
