# 自動テスト管理

## 1. 目的と管理基準

- 本書は現在リポジトリに存在するテストコードの台帳。確定仕様は [SPECIFICATION.md](SPECIFICATION.md)、実行実績と残件は [PROGRESS.md](PROGRESS.md)、開発順序は [ROADMAP.md](ROADMAP.md)、作業規則は [AGENTS.md](AGENTS.md) を参照する。
- 2026-12-19棚卸し。作業フォルダー D:/素材/請求書のソフト/invoice、main、コミット 7bf8bb7（Electron版の画像専用IPCへの分離）。開始時に未コミット差分なし、ローカルの origin/main より1コミット先行。今回の棚卸しはコード確認のみで再実行していない。
- 第2工程の合格記録は2026-12-19、基準コミット 7fe7699 からの実装差分、60件合格。第3工程は2026-12-19、基準コミット 7bf8bb7 からの作業差分で62件合格（親1件、子6件、その他55件）。PHP/DBの独立4件は実行環境を確認できず未実行。第1工程のGemini第三者検証は保留中。
- 第4工程は2026-12-19、基準コミット 30b153f からの作業差分で同じ既存62件を再実行し全件合格（失敗・スキップ0）。追加したPHP/DB結合5件と従来の独立4件は実行環境がなく未実行。
- 帳票ヘッダー構造整理は2026-12-19、基準コミット 04f7042 からの作業差分で63件合格（親1件・子6件、失敗・スキップ0）。SEAL-02とWEB-01の共有fixtureの座標検査を拡張。PHP/DB結合9件は未実行。
- アプリヘッダー構造整理は2026-12-19、基準コミット 7883878 の作業差分で回帰65件合格（親1件・子6件、失敗・スキップ0）。追加のHEADER-01/02は保存失敗・長文表示の確認を含めた最終単独再実行でも2件合格。PHP/DB結合9件は未実行。
- 第4工程の残存検証は2026-12-19、基準コミット 63c6aa9 で環境を再確認。PHP・MySQL/MariaDBの実行環境と専用DB設定を確認できず、QA-01〜04・QA-IMG-01〜05の9件は未実行（合格0・失敗0）。両テストスクリプトのNode構文チェックは合格。環境整備・本番データへの操作は未実施。詳細は [PROGRESS.md](PROGRESS.md) を参照する。
- 実行結果は対象コミット、日時、実行条件、件数、合否、失敗・未確認項目を伴って記録する。合成データ、一時フォルダー、専用プロファイルを使う。
- テストIDは本書で割り当てた固定ID。実際のテスト名・ファイル・宣言行と対応させる。1テスト内で複数の条件を検証していても件数を増やさない。Nodeの実行結果にカウントされる親子テストは親と子を区別する。
- 以下の「目的／期待結果」はコード中のアサーションが対象とする範囲。合格記録があっても、模擬した処理、実サーバー・実機などの確認範囲を混同しない。

- 2026-12-19、基準 ae3f418。専用の常設ローカル環境でPHP/DB結合9件を実行。QA-01〜04は4件合格、QA-IMG-01〜05は5件失敗（共通beforeでHTTP 500、個別本体は未到達。images.phpのUTF-8 BOMに起因するPHP構文エラー）。スキップ0。既存65件の再実行なし。環境・原因・ログは [PROGRESS.md](PROGRESS.md) を参照。

- 2026-12-19、基準 ae3f418、images.phpのUTF-8 BOMのみ除去後、PHP構文検査合格。専用ローカル環境でQA-IMG-01〜05を再実行し5件合格（失敗・スキップ0）。合格済み69件は再実行なし。前回のQA-01〜04の4件と合わせ、残存9件の合格記録が揃った。

## 2. 件数と実行方法

### 第3工程の実行対象62件

| 分類 | ファイル | 第1工程まで | 第2工程追加 | 第3工程追加 | 計 |
| --- | --- | ---: | ---: | ---: | ---: |
| SQLite・管理領域・移行・画像参照・バックアップ | test/storage-areas.test.js | 32 | 2 | 1 | 35 |
| 復元・巻き戻し・中断回復 | test/storage-restore.test.js | 14 | 0 | 0 | 14 |
| 復元完了時の再起動・終了 | test/restore-completion.test.js | 5 | 0 | 0 | 5 |
| ライセンス発行コマンド | test/issue-license.test.js | 2 | 0 | 0 | 2 |
| ライセンス入力・保持・表示 | test/license.test.js | 2 | 0 | 0 | 2 |
| Electron共通画像加工 | test/issuer-image.test.js | 1 | 0 | 0 | 1 |
| Electron画像専用IPC・mm保存 | test/storage-image-ipc.test.js | 0 | 1 | 0 | 1 |
| Electron印影mm・PDF | test/seal-width.test.js | 0 | 0 | 1 | 1 |
| Chromeの検証用Web・Web簡易版 | cloud-auth-qa/seal-height-headless.cjs | 1 | 0 | 0 | 1 |
| **計** | **9ファイル** | **57** | **3** | **2** | **62** |

内訳の根拠は Node のテスト宣言とループ。storage-areas はトップレベル29件（親1件を含む）と子6件。storage-restore は単独9件と中断の5条件。restore-completion は単独3件と終了応答の2条件。62件中、親テスト1件は6条件の集約結果でもあるため、末端の検証単位は61件。第2工程の追加は AREA-02、AREA-03、IMG-02、第3工程の追加は AREA-29、SEAL-01。IMG-01、IMG-02はmm制約・保存の検証を追加して既存IDを継続使用。

帳票レイアウト検証では SEAL-02 を1件追加し、WEB-01を拡張した。現在の同じ回帰コマンドの対象は63件（親1件・子6件、末端62件）、独立PHP/DBの9件を加えた台帳は72件。

アプリヘッダーの配置検証で HEADER-01、HEADER-02 を独立のヘッドレススクリプトに追加した。既存63件と合わせた回帰対象は65件、PHP/DB独立9件を含む台帳は74件。実行は `node --test test/*.test.js cloud-auth-qa/seal-height-headless.cjs cloud-auth-qa/header-layout-headless.cjs`。

第5工程では QA-IMG-06・07、QA-IMG-WEB-01を追加し、WEB-01を拡張した。回帰対象65件、独立PHP/DB 11件、実Chrome/PHP/DB 1件の台帳77件（親1件・子6件を含む、末端76件）。今回の対象19件は最終実行で全件合格。他の58件は再実行していない。詳細は [PROGRESS.md](PROGRESS.md) を参照。

### 実行コマンド

ルートから PowerShell で実行する。Node.js は node:sqlite、node:test、JSON.rawJSON、WebSocket を使える環境（調査時 v26.14.0）。依存パッケージは package-lock.json に従ってインストール済みであること。Electron・Chromeの起動権限と一時フォルダーの書き込み権限が必要。

~~~powershell
# package.json の test（node --test）。test/ の61件を対象とするファイル構成
npm test

# 第3工程で実行した62件の明示コマンド
$env:INVOICE_QA_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node --test test/*.test.js cloud-auth-qa/seal-height-headless.cjs

# 特定ファイルを実行する例
node --test test/storage-areas.test.js
~~~

Chromeスクリプトの既定実行ファイルは C:\Program Files (x86)\Google\Chrome\Application\chrome.exe。利用環境に合わせて INVOICE_QA_CHROME を指定する。通常の npm test は名前規則に合う test/ のファイルを自動探索するコマンド。今回その実行件数を再取得していない。QAの4つのテスト用 .cjs は明示指定する。

### 対象環境と検証方法の凡例

| 記号 | 対象環境・実行条件 | 実際の検証と模擬範囲 |
| --- | --- | --- |
| N | ローカルNode、必要に応じて一時DB・画像・設定 | 実処理・SQLite・ファイル・ハッシュを比較。ブラウザー・Electronは起動しない。障害注入は各行を参照 |
| V | Node vm、合成レコード | 実際の画面JSとデータ管理関数を読み込み、DOM・画面イベント・保存API等を模擬 |
| I | Node、一時DB・画像・設定 | 実際のメイン側IPC登録・ハンドラー、SQLite等を呼ぶ。IPCイベント・画面ウィンドウ・ダイアログ・購入状態を模擬。画像検査の関数はヘッダー寸法取得を代用する場合がある |
| M | Node、模擬オブジェクト | Electron app・dialog・終了・再起動等の呼び出し・順序を検証 |
| K | Node、生成したEd25519テスト鍵と一時出力・プロファイル | 実発行コマンド、実署名検証・保存を確認。本番鍵や購入実績は使わない |
| A | Node vm＋K、必要に応じてSQLite | main/preload/製品キー入力/アカウント表示の実コード、鍵・保存は実処理。Electron、DOM、IPC通信、再起動は模擬、fetchは拒否 |
| E | electronパッケージ・非表示BrowserWindow・専用一時プロファイル | 実ChromiumレンダラーでDOM・Canvas・FileReaderを操作。ファイル選択はDataTransfer、保存済みデータ利用状態を模擬。HTTP/HTTPS遮断 |
| EI | 実Electron、非表示BrowserWindow・本体preload・実IPC・一時SQLite・専用プロファイル | テスト専用mainを起動し、購入状態・保存先を供給。実画像デコーダー・ファイル管理・DB・別プロセス再起動を確認。ネット遮断、ファイル選択・alertは模擬 |
| C | 実Chromeヘッドレス・専用プロファイル・ループバックHTTP/動的ポート・CDP | 本体HTML/CSS/JS、実Canvas・DOM・CSS・PDF生成。PHP/DB/セッション応答はfixture HTTPサーバー、window.print/alertとファイル選択を模擬。外部HTTPS遮断 |
| P | ローカルPHP・MySQL/MariaDB専用テストDB、HTTPループバック | 実PHP/PDO/GD・DB・HTTP応答を検証。Node fetchでCookie/CSRFを扱うクライアントを模擬し、ブラウザーは起動しない |
| H | PHP CLI、一時public_html構成、DB接続不要 | PHP実処理、HTTPS/ホスト/メソッドを環境設定で模擬。実Webサーバー・TLS/BASIC認証は使用しない |

各一覧の見出しにファイル・実行コマンドを記載し、各行の開始行・環境記号と組み合わせて該当箇所、実行条件、検証方法、模擬の有無を特定できるようにする。同一ファイルの全件を実行するコマンドであり、単独件の実行には node --test --test-name-pattern="テスト名" <ファイル> も利用できる。子テストは親の条件も選択する。

## 3. 自動テスト一覧（65件）

### ライセンス発行（2件）

ファイル [test/issue-license.test.js](test/issue-license.test.js)。実行 node --test test/issue-license.test.js。Kの条件。

| ID | コード上のテスト名 | 分類・目的／期待結果 | 行 | 環境・方法 |
| --- | --- | --- | ---: | --- |
| KEY-01 | 対応する鍵で発行したライセンスを既存の検証が受理し、既存の出力は上書きしない | 発行・互換。INV1形式、ペイロード、実検証で購入済み、再発行は失敗し同じ出力を保持 | 35 | K・CLI起動、ファイル比較 |
| KEY-02 | 対応しないEd25519公開鍵で発行を拒否し、出力ファイルを作らない | 発行エラー。別鍵で終了コード1、エラー、出力なし | 55 | K・別鍵でCLI |

### ライセンス入力・保持（2件）

ファイル [test/license.test.js](test/license.test.js)。実行 node --test test/license.test.js。Aの条件、boot() は模擬起動。

| ID | コード上のテスト名 | 分類・目的／期待結果 | 行 | 環境・方法 |
| --- | --- | --- | ---: | --- |
| LIC-01 | 発行した製品キーをオフラインで入力し、未ログインのまま再起動後も購入済みと表示する | 認証と表示。空白付きキー受理・未ログイン維持・再起動・整形済み旧JSON読込・破損JSON拒否、保存先設定未作成 | 158 | A・発行、メニュー/入力イベント、ファイル比較、fetch禁止 |
| LIC-02 | 改変キーと保存失敗で有効なライセンス、管理用フォルダ設定、請求書データを保持する | 認証保護。改変・製品違い・形式違い・rename失敗を拒否、3ファイル同一、再起動後の購入済みとDB読込 | 181 | A＋N・合成SQLite、rename失敗模擬 |

### SQLite・領域・移行・バックアップ（35件）

ファイル [test/storage-areas.test.js](test/storage-areas.test.js)。実行 node --test test/storage-areas.test.js。一時フォルダーと合成レコードを使用し、V/Iでは画面・IPC等を模擬する。AREA-22は親テスト、AREA-22-01〜06は子テスト。

| ID | コード上のテスト名 | 分類・目的／期待結果 | 行 | 環境・方法 |
| --- | --- | --- | ---: | --- |
| AREA-01 | 従来の1領域データを同じ形式で保存し、起動時に読み込む | 旧形式互換。保存・復元・送出データが元と一致 | 148 | N＋V・スナップショット比較 |
| AREA-02 | 画像IPCは所属と用途を確認し、不正参照や旧画像本体の保存を拒否する | 画像IPC。本人取得成功、他領域取得・参照移動・用途違い・他領域削除・画像本体送信・16MiB超過拒否、書込失敗で元ファイル維持 | 159 | I＋N・IPC戻り値、linkSync失敗模擬、ハッシュ |
| AREA-03 | 旧SQLiteの埋め込みDataURLを読み取り専用で開き、明示保存で従来の画像参照へ変換する | 画像互換。埋込画像の起動読込時は無変更、明示保存後も全内容一致 | 193 | I＋N・SQLite行へ旧画像埋込、ハッシュ |
| AREA-04 | 3領域を含む保存スナップショットと起動時の準備でID・所属・共通顧客を維持する | 保存・復元。領域IDの予約、3領域・共通顧客を欠損なく往復 | 219 | V＋N・準備結果、DB比較 |
| AREA-05 | 複数領域のバックアップと復元ジャーナルでDBと画像を往復できる | 形式1バックアップ。全領域と画像の復元、ジャーナル終了 | 235 | N・作成/検証/復元 |
| AREA-06 | 旧形式の複数領域では所属不明の顧客を操作せず、保存データ自体を保持する | 領域分離。選択領域の請求書/発行者のみ、共通顧客操作拒否、全体保存一致 | 257 | I＋V＋N・一覧・操作戻り値とDB |
| AREA-07 | 通常の復元操作と再起動確認で、複数領域のバックアップを利用できる | 旧ジャーナル互換。形式情報を除いた復元後も記録領域と全データ復元 | 285 | I＋V＋N・旧ジャーナルを合成 |
| AREA-08 | 別領域の請求書IDでは開く・更新・削除ができず、新規登録は表示中の領域に属する | 請求書所属。別領域操作拒否、新規の所属と既存請求書維持 | 315 | V・直接関数/状態比較 |
| AREA-09 | 別領域の発行者や口座のID指定を拒否し、過去の請求書のスナップショットは保持する | 発行者・口座所属。別領域選択/削除/改変拒否、履歴維持 | 332 | V・クリック/入力模擬 |
| AREA-10 | 画像の読み込み中に領域が変わると、古い領域の画像編集を開始しない | 競合。旧領域のonload後も切り抜き未開始、記録不変 | 364 | V・Imageと遅延onload模擬 |
| AREA-11 | 複数オーナーと登録先が存在しないデータを拒否する | データ検証。複数オーナー、誤ownerId、誤areaIdを拒否 | 384 | N・検証エラーのパス |
| AREA-12 | 記憶した領域が存在しない場合は最初の領域を選び、他の利用者設定を保持する | 起動選択。無効IDから先頭へ、別設定維持 | 396 | V・復元/保存準備 |
| AREA-13 | メモリ内では顧客の一覧・検索・取得・更新・削除・請求書への適用を所属で制限する | 顧客所属。別領域非表示/操作不可、本人の新規/更新/適用/削除成功 | 406 | V・模擬画面と関数 |
| AREA-14 | 新形式は領域別の業務設定を保持し、旧形式との混在を拒否する | 形式2設定。領域別税率保持、旧・新所属/設定混在拒否 | 436 | V＋N・検証 |
| AREA-15 | 旧形式の診断は参照先・未割当・履歴のIDを報告し、元DBと画像を書き換えない | 移行診断。候補/未割当/削除済み参照/元ハッシュと割当見本、読取後不変 | 458 | N・実CLI実行 |
| AREA-16 | 異なる形式への書き込みと形式2のDBからの全体バックアップは拒否する | 形式互換。形式1↔2書込、形式2全体バックアップ、形式不一致マニフェスト拒否 | 485 | N・SQLite/マニフェスト改変 |
| AREA-17 | 診断後に明示した所属だけで別フォルダに候補を作り、履歴と画像を保持する | 移行候補。明示割当、全履歴・画像・元DB/設定維持、現在所属への表示制御 | 531 | N＋V・実CLI、ハッシュ |
| AREA-18 | 候補の作成前に未確定・重複・不明な所属先と診断後の変更を拒否する | 移行入力。欠落/重複/領域不明/業務設定未確定/元変更を拒否、候補なし | 568 | N・不正計画 |
| AREA-19 | 候補の画像保存に失敗しても作業領域だけを片付け、元DB・画像・設定を維持する | 移行障害。候補なし、元・設定のハッシュ一致 | 581 | N・linkSync失敗模擬 |
| AREA-20 | 形式2のSQLite保存は外部キーと複数アカウントの設定を保持し、書き込み失敗時に元のスナップショットに戻す | 保存原子性。外部キー・設定確認、書込中断で直前データ維持 | 595 | N・DBトリガーでABORT |
| AREA-21 | 既存の形式1バックアップで形式2のDBを上書きしない | 復元互換。上書き拒否、元DB・設定・ジャーナル維持 | 616 | N・異形式の復元 |
| AREA-22 | 形式1・2は起動時に従来の領域を開き、請求書保存で別領域を保持する | 起動選択・回帰（親）。以下6条件がすべて完了し、選択・保存・再起動と別領域保護を満たす | 660 | I＋V＋N・子テスト集約 |
| AREA-22-01 | 形式1 一件 | 起動選択。唯一領域、件名保存、他領域・画像等維持、再起動一致 | 663 | I＋V＋N・形式1の1領域 |
| AREA-22-02 | 形式1 前回の選択あり | 起動選択。前回の第2領域、保存・再起動、他領域維持 | 663 | I＋V＋N・形式1の2領域、有効ID |
| AREA-22-03 | 形式1 前回のIDが無効 | 起動選択。第1領域へ戻り、保存・再起動、他領域維持 | 663 | I＋V＋N・形式1の2領域、無効ID |
| AREA-22-04 | 形式2 一件 | 起動選択。唯一領域、件名保存、他領域・画像等維持、再起動一致 | 663 | I＋V＋N・形式2の1領域 |
| AREA-22-05 | 形式2 前回の選択あり | 起動選択。前回の第2領域、保存・再起動、他領域維持 | 663 | I＋V＋N・形式2の2領域、有効ID |
| AREA-22-06 | 形式2 前回のIDが無効 | 起動選択。第1領域へ戻り、保存・再起動、他領域維持 | 663 | I＋V＋N・形式2の2領域、無効ID |
| AREA-23 | 形式2はメインプロセスで選択中の所属を確認し、2アカウントを別々に作成・検証する | 形式2バックアップ。無効/別ID拒否、各領域データと参照画像のみ、共有画像・過去履歴維持、元・設定・検証先不変 | 716 | I＋N・2件作成、所属とハッシュ |
| AREA-24 | 形式2を管理用フォルダ未設定のPCで復元し、再起動で対象データと履歴画像を開く | 形式2復元。未設定→空フォルダ、対象データ、形式/IDジャーナル、復元後ハッシュ一致 | 776 | I＋V＋N・フォルダ選択模擬 |
| AREA-25 | 形式2は空でない復元先を拒否し、配置に失敗したとき今回のファイルだけを取り除く | 形式2保護。既存DB/ファイル/フォルダ・途中追加を拒否、配置失敗で元と設定・既存バックアップ維持 | 827 | I＋N・copyFileSync/linkSync介入 |
| AREA-26 | 形式2の検証は対象ID・形式・混入レコード・混入画像を拒否する | バックアップ検証。ID不一致/欠落、形式違い、別領域/余分なテーブル、未記載/余分な画像を拒否 | 896 | N・DB/マニフェスト/画像改変 |
| AREA-27 | 形式2の画像書き込みやマニフェスト公開の失敗時は元DBと元画像を保持する | 作成障害。既存バックアップ・元DB・画像・設定のハッシュ一致、不完全な追加なし | 946 | N・linkSync/renameSync失敗模擬 |
| AREA-28 | バックアップ画面とpreloadは形式2の対象IDを渡し、どちらの形式も検証後に復元ボタンを表示する | UI連携。形式2のIPC引数・案内、形式1の全体案内、双方の復元ボタン表示 | 970 | V＋I（IPC応答模擬のみ）・DOM状態 |
| AREA-29 | 印影のmm項目は5〜30の整数を受理し、旧px形式と互換性を保つ | mm保存。旧pxデータの往復、5/21/30の発行者・請求書への保存、4/31/小数/文字列/nullの拒否、失敗後のDB保持 | 1011 | N・実SQLite/保存検証 |

### 復元・巻き戻し・中断回復（14件）

ファイル [test/storage-restore.test.js](test/storage-restore.test.js)。実行 node --test test/storage-restore.test.js。一時SQLite/画像/設定/バックアップを生成する。実子プロセスの強制終了では、ファイル操作のチェックポイントをテスト内で挿入する。Windowsはリンク先フォルダー確認にjunctionを使用する。

| ID | コード上のテスト名 | 分類・目的／期待結果 | 行 | 環境・方法 |
| --- | --- | --- | ---: | --- |
| REST-01 | 上書き成功後も既存ファイルを保持し、起動確認後に退避を削除する | 上書き復元。新DB、既存非DBファイル不変、起動確認後退避なし | 160 | N・復元/ハッシュ |
| REST-02 | 別フォルダでは既存DBを拒否し、別の場所へ正常復元した場合も元のデータを保持する | 復元先保護。既存DB拒否、別先成功、旧フォルダと無関係ファイル不変 | 177 | N・フォルダ条件 |
| REST-03 | 同名の異なる画像がある場合は既存ファイルをすべて保持する | 画像衝突。RESTORE_IMAGE_CONFLICT、元ハッシュ一致、ジャーナルなし | 194 | N・異内容の画像作成 |
| REST-04 | リンク先のフォルダへの復元は拒否し、リンク先のファイルに触れない | パス保護。リンク先拒否、ファイル不変 | 209 | N・実junction/リンク |
| REST-05 | 別フォルダに復元して設定の保存に失敗すると、今回のファイルだけを撤去する | 設定失敗。元の設定・既存ファイル維持、作成物/ジャーナル撤去 | 219 | N・設定commit例外模擬 |
| REST-06 | プロセスを強制終了した後に復旧する (stage) | 中断復旧。ステージ作成時停止、再起動後元DB・画像・設定維持、ジャーナルなし | 233 | N・mkdirSync介入＋実子プロセス終了 |
| REST-07 | プロセスを強制終了した後に復旧する (image) | 中断復旧。画像公開時停止、元一式と設定維持 | 233 | N・linkSync介入＋実子プロセス終了 |
| REST-08 | プロセスを強制終了した後に復旧する (database) | 中断復旧。DB差替時停止、元一式と設定維持 | 233 | N・renameSync介入＋実子プロセス終了 |
| REST-09 | プロセスを強制終了した後に復旧する (new database) | 中断復旧。新規DB公開時停止、元DBなしの状態へ復旧 | 233 | N・linkSync介入＋実子プロセス終了 |
| REST-10 | プロセスを強制終了した後に復旧する (settings) | 中断復旧。別フォルダの設定更新前停止、元設定/ファイル維持 | 233 | N・設定commit介入＋実子プロセス終了 |
| REST-11 | 再起動時の画面復元が失敗した場合も元のDBと画像に戻す | 起動失敗。起動確認falseで元ハッシュ一致、ジャーナルなし | 248 | N・画面復元結果falseを供給 |
| REST-12 | 後片付け中の中断後は正常復元済みのデータを保持する | 中断復旧。確定済みデータを保持、再起動でジャーナル終了 | 259 | N・rmSync介入＋実子プロセス終了 |
| REST-13 | IPCでバックアップ作成・検証・上書きの取消と実行・再起動後の後片付けを行う | 復元操作。取消保持、実行後の保存/設定ブロック、再起動確認後保存成功 | 269 | I＋N・各ダイアログ/再起動を模擬 |
| REST-14 | 管理用フォルダ未設定のIPCはフォルダ選択から開始する | 未設定復元。検証→選択→復元成功、対象DB一致 | 334 | I＋N・フォルダ選択模擬 |

### 復元完了（5件）

ファイル [test/restore-completion.test.js](test/restore-completion.test.js)。実行 node --test test/restore-completion.test.js。Mの条件。

| ID | コード上のテスト名 | 分類・目的／期待結果 | 行 | 環境・方法 |
| --- | --- | --- | ---: | --- |
| DONE-01 | 今すぐ再起動を選ぶと、確認後に再起動を予約して終了する | 再起動。確認前は操作なし、選択後relaunch→exit | 18 | M・Promise/操作配列 |
| DONE-02 | 終了またはダイアログが閉じられた場合はアプリを終了する (1) | 終了。終了ボタンでexitのみ | 40 | M・応答1 |
| DONE-03 | 終了またはダイアログが閉じられた場合はアプリを終了する (-1) | 終了。閉じるでexitのみ | 40 | M・応答-1 |
| DONE-04 | 親ウィンドウが閉じられていても確認を表示する | 親閉鎖時。親なしダイアログ、終了 | 49 | M・isDestroyed真 |
| DONE-05 | 再起動リクエストに失敗しても編集画面に戻らず終了する | 再起動障害。ログ1回、exit | 61 | M・relaunch例外模擬 |

### 実Electronの画像・印影関連（4件）

| ID | コード上のテスト名 | 分類・目的／期待結果 | ファイル・行／実行コマンド | 環境・方法 |
| --- | --- | --- | --- | --- |
| IMG-01 | Electron issuer crops preserve source, shape, transparency and invoice snapshots | 共通画像加工。印影709×709/709×355/355×709、ロゴ750×188/175×350/70×35、透明/白背景と色、原画像一致、再切り抜き、mm幅変更・取消と履歴保持。縦長は有効な15mmで登録し5mmへ変更 | [issuer-image.test.js:117](test/issuer-image.test.js#L117) ／ node --test test/issuer-image.test.js | E・実UI/Canvas画素比較。メモリ保存利用状態・ファイル選択模擬、起動子60秒/テスト90秒 |
| IMG-02 | binary image IPC handles two 10 MB originals, restart, recrop, history and backup | 画像IPC。PNG約10MB×2、JPEG/WebP/GIF/BMPの原画像検査、SHA-256一致、通常保存の画像分離、2回起動、再切り抜き、請求書履歴、原画像重複なし、不正所属/パス/画像/画素数/参照拒否、バックアップと復元後一致。初期21mm、請求書へのコピー・SQLite保存・再起動、マスター30mmへ変更して画像識別子/原画像/加工画像と旧請求書の21mm保持 | [storage-image-ipc.test.js:157](test/storage-image-ipc.test.js#L157) ／ node --test test/storage-image-ipc.test.js | EI＋N・実ファイル/IPC/バイトとハッシュ比較、購入状態・保存先・ファイル選択・alert模擬、各起動80秒/テスト180秒。大容量バックアップは形式1 |
| SEAL-01 | Electron seal mm dimensions, height protection, legacy snapshots and preference persist with A4/B5 PDF | 印影共通仕様。21mm初期、有効5/21/30と寸法計測、縦長の高さ30mm、上限超過・範囲外・小数・空欄拒否、保存値優先、localStorage使用不可時の代替と再起動後記憶、旧56px・換算15mm、請求書幅個別確定と履歴保持、原画像/709px、乗算100%、印刷拒否、A4/B5実PDF画像と警告時の画像なしPDF | [seal-width.test.js:181](test/seal-width.test.js#L181) ／ node --test test/seal-width.test.js | E・実ElectronのDOM/Canvas/CSS/printToPDF、製品キー・メモリ保存利用状態・ファイル選択・アプリ印刷呼出/alert模擬、localStorage不使用を例外模擬、同じ専用プロファイルで2回起動（各70秒、テスト150秒） |
| SEAL-02 | Electron issuer overlay preserves invoice geometry and page breaks at all seal sizes | A4/B5×標準・長い発行者情報とロゴ・80明細・代表者未入力×5/21/30mm・縦長・横長・旧56pxの48条件。印影なしの基準と行・明細表の座標、ページ分割、印影の寸法と範囲、ロゴ等との重なり、印刷メディアの座標を比較 | [seal-width.test.js](test/seal-width.test.js) ／ node --test test/seal-width.test.js | E・実ElectronのDOM/Canvas/CSS、合成請求書・保存済みデータ利用状態模擬、専用プロファイル、150秒。48条件を1テストに集約 |

### 実ChromeのWeb回帰（1件）

| ID | コード上のテスト名 | 分類・目的／期待結果 | ファイル・行／実行コマンド | 環境・方法 |
| --- | --- | --- | --- | --- |
| WEB-01 | QA seal initial value, physical height, and print protection | 印影・印刷。初期21mm・前回値/再読込、旧px・明示mm、30mm最大709×709px（600dpi相当）、縦長拒否・幅変更・取消/不正値、旧白背景/透過/破損画像、警告と印刷停止、乗算/不透明度、ロゴ通常描画、A4/B5帳票内寸法とPDF画像、Web簡易版旧px/印刷呼出 | [seal-height-headless.cjs:104](cloud-auth-qa/seal-height-headless.cjs#L104) ／ node --test cloud-auth-qa/seal-height-headless.cjs | C・実Chrome/CDP、モックAPIの保存済みデータ。CSS計測・Page.printToPDFのPDFヘッダー/画像検査、window.print呼出模擬。90秒 |

第5工程のWEB-01では同じ実Chromeと模擬画像APIを使い、ロゴ/印影の画像組ID、709×709px・750×350px以内の加工、保存・再読込・原画像再切り抜き、表示幅変更時の非再加工、原画像・加工画像登録失敗、JSON保存失敗、画像取得失敗時の下書き保持とPDFを追加確認する。

WEB-01には共通の [seal-layout-fixture.cjs](cloud-auth-qa/seal-layout-fixture.cjs) による印影なしとの比較を追加した。検証用WebはA4/B5×5/21/30mm・縦長・横長・旧56pxの12条件（長い発行者情報、ロゴ、80明細）、Web簡易版はA4/B5旧56pxの2条件。共通fixtureは独立テストに数えない。

ヘッダー構造整理後は同じfixtureでタイトル・独立した請求書情報テーブル・請求先・発行者情報・フッター・ロゴ・行構成の座標不変、請求書情報の右列配置と印影の所属（発行者情報の直下かつ絶対配置の基準）、請求書情報・宛先・ロゴ・明細表との非重複を追加検証する。代表者未入力を含むSEAL-02の48条件とWEB-01の14条件はすべて合格し、テスト件数の増減はない。

比較用PDFを書き出す場合は、既存の空の検証用フォルダーを `INVOICE_LAYOUT_ARTIFACT_DIR` に、旧 `document.css` のファイルを任意の `INVOICE_LAYOUT_BASELINE_CSS` に指定してSEAL-01またはWEB-01を実行する。利用者が調整したCSSは直接変更せず、旧版のCSSは検証ウィンドウ内に一時的に適用する。SEAL-02は同じ出力フォルダーに座標JSONを保存する。

### アプリヘッダーの回帰（2件）

`node --test cloud-auth-qa/header-layout-headless.cjs` で実行する。専用Chromeプロファイル・Electronレンダラー、専用のループバックHTTPサーバー、合成請求書を使用する。`INVOICE_HEADER_ARTIFACT_DIR` に出力済みの検証用フォルダーを指定すると画面PNGを保存し、`INVOICE_HEADER_BASELINE_DIR` に変更前の `index.html` と `css/layout/shell-header.css` を指定すると変更前も撮影する。通常設定・保存データ・実クラウドに接続しない。

| ID | テスト名・目的 | ファイル・環境 |
| --- | --- | --- |
| HEADER-01 | Chrome header displays QA login/logout, cloud save and simple mode without overlap。検証用Webのログイン・保存結果・ログアウト、Web簡易版、アカウント・設定操作、幅1440/560/360pxの座標と表示条件 | [header-layout-headless.cjs](cloud-auth-qa/header-layout-headless.cjs)・実Chrome/C、認証と保存APIは合成HTTP応答 |
| HEADER-02 | Electron header displays purchase and local save updates with responsive controls。未認証から購入済み、起動案内、未保存・保存成功・失敗、アカウント・設定操作、幅1440/560/360px、長文案内の座標と表示条件 | [header-layout-headless.cjs](cloud-auth-qa/header-layout-headless.cjs)・実Electron/E、ライセンスと保存IPC応答を模擬 |

## 4. 65件とは別の独立テスト・検証スクリプト

### Web画像ファイル管理のPHP/DB結合テスト（7件）

第4工程で [qa-images-flows.cjs](cloud-auth-qa/qa-images-flows.cjs) を追加。既存の62件とPHP/DBの4件には含まれない。PHP 8.2以降、GD、PDO MySQLと使い捨てのローカルDBが必要。合成アカウント3件を登録し、一時ドキュメントルート、専用画像ディレクトリ、セッションで実PHPを起動する。障害テストはファイル衝突・ディレクトリ作成不能と対象アカウント限定のDBトリガーで再現する。実サーバーや実利用者DBは使用しない。

実行は使い捨てDBに `schema.sql`、`qa-invoices.sql`、`qa-images.sql` を順に適用し、READMEのローカルDB設定と明示的な `INVOICE_CLOUD_QA_IMAGE_TEST_DB=1` を設定した上で `node --test cloud-auth-qa/qa-images-flows.cjs`。第4工程ではPHPとDB環境が確認できないため5件とも未実行。Nodeの構文チェックのみ実施。

残存検証（63c6aa9）でも5件は未実行。2026-12-19（ae3f418）に実行し、共通準備の原画像登録で5件とも失敗した。BOM除去を承認後、同日（ae3f418からの差分）に再実行し5件すべて合格。既存テストコード未変更。PHPサーバーはテスト自身が `memory_limit=256M`、`post_max_size=16M` を指定して起動し、公開領域外の画像保存先も一時領域に自動作成する。現行の共通前処理には専用DBへの接続が必須であり、QA-IMG-05も単独のCLI条件であってもこの前処理を経由する。

| ID | テスト名・目的／期待結果 | 宣言行 | 環境・方法 |
| --- | --- | ---: | --- |
| QA-IMG-01 | 原画像・加工済みPNGの登録、バイナリ取得、SHA-256と組の保持、同一所有者の重複防止、別所有者の別登録 | 174 | P・実PHP/DB/ファイル |
| QA-IMG-02 | 未ログイン、CSRF不正、別所有者のID/ハッシュ・組・参照、不正IDと直接URLを拒否 | 199 | P・合成セッション、実HTTP/DB |
| QA-IMG-03 | 形式不一致、破損、16 MiB/1,600万画素の境界、約10MB、加工済みPNGの寸法、元画像を超える拡大を拒否 | 220 | P・合成バイナリと実GD |
| QA-IMG-04 | ファイル配置失敗・DB登録失敗で該当の登録が確定せず、既存画像・旧請求書を保持、再試行可能 | 240 | P・実ファイル衝突、実DBトリガーによる障害 |
| QA-IMG-05 | 公開領域内・相対パス・不存在・非正規パス・リンクを保存先として拒否 | 277 | P・PHP CLIと一時ディレクトリ |
| QA-IMG-06 | 画像組IDのみの請求書保存・再取得・上書き、64 KiB超の加工PNG、元画像、過去請求書・旧Base64保持 | 294 | P・実PHP/DB/ファイル |
| QA-IMG-07 | 別所有者・不正/不存在ID・用途違い・高さ超過・ファイル欠落の参照を拒否、保存済み請求書保持 | 326 | P・実PHP/DB/ファイル |

第4工程時点では、この5件を含む台帳上の自動テストは71件（62件の回帰対象＋独立9件）。帳票レイアウト検証での1件追加後は72件。PHPの動的メモリ制限、実サーバーのGD形式対応、負荷・HTTP上限、ファイルシステムの保証、BASIC認証を含むHTTPS配置は追加確認が必要。

### 実Chrome/PHP/DBの画像参照操作（1件）

| ID | テスト名・目的／期待結果 | 対象・実行方法 |
| --- | --- | --- |
| QA-IMG-WEB-01 | 実ChromeとPHP/DBで画像参照を新規保存・再読込・再切り抜き・上書きする。合成登録・メニューからログイン、ロゴと印影登録、JSONの参照ID、元画像再取得、前回画像保持、表示幅変更、PDF内画像を検証 | [qa-image-browser.cjs:13](cloud-auth-qa/qa-image-browser.cjs#L13) ／ 実Chrome/CDP・PHP/MySQL・専用DB・合成画像。ファイル選択はDataTransferで模擬。 |

専用ローカル環境で起動・初期化・単独実行・停止するコマンドは PowerShell 7 の `& 'D:\素材\請求書のソフト\ローカル検証環境\Invoke-InvoiceQA.ps1' -Tests 'qa-image-browser.cjs'`。ブラウザーと既存WEB-01のCDP接続・待機処理は browser-cdp.cjs を共用する。独立テストには数えない。

### PHP/DB連携の独立自動テスト（4件）

ファイル [cloud-auth-qa/qa-flows.cjs](cloud-auth-qa/qa-flows.cjs)。実行 node --test cloud-auth-qa/qa-flows.cjs。2026-12-18に既存APIを含む4件合格の過去記録あり（PROGRESS.md）。第2工程60件・第3工程62件の実行には含まれない。第3工程ではPHP・MySQL/MariaDBのローカル実行環境を確認できず、4件とも未実行。PHPコードへの変更はない。

残存検証（63c6aa9）でも4件は未実行。2026-12-19（ae3f418）のローカル実行では4件すべて合格。QA-04はPHP CLIのみで実行できる。

常設環境での実行（PowerShell 7、起動・DB初期化・API11件実行・停止を一括実施）は `& 'D:\素材\請求書のソフト\ローカル検証環境\Invoke-InvoiceQA.ps1'`。個別操作・ログの場所は同フォルダーの README.md を参照。

実行条件は [cloud-auth-qa/README.md](cloud-auth-qa/README.md) のローカル結合テスト手順を参照。PHP 8.2以降、PDO MySQL・PNG検査にGD、一時MySQL/MariaDB、schema.sql と qa-invoices.sql を専用DBに適用し、環境変数で専用DBへの接続を設定する。テストは合成アカウントと請求書をDBに書き込むため、廃棄可能な専用DBを使用する（コードに登録データの終了時削除処理はない）。本番DBは使用しない。PHP CLI検査用には INVOICE_CLOUD_QA_PHP でPHPの実行ファイルを指定できる。INVOICE_CLOUD_QA_TEST_URL はHTTP・127.0.0.1に限定される。

全4件では請求書APIが /invoice-cloud-auth-qa/index.php に固定されているため、一時ドキュメントルートの invoice-cloud-auth-qa/ 以下にPHPを配置する。READMEの最初にある public をルートとする単体認証起動手順はAPIの配置を伴う全4件の実行条件と異なる。

~~~powershell
# 専用DB設定および一時配置を済ませた端末でローカルPHPを起動
php -S 127.0.0.1:8088 -t "<一時ドキュメントルート>"
# 別端末でルートから
$env:INVOICE_CLOUD_QA_TEST_URL = 'http://127.0.0.1:8088/invoice-cloud-auth-qa/'
node --test cloud-auth-qa/qa-flows.cjs
~~~

| ID | コード上のテスト名 | 分類・目的／期待結果 | 行 | 環境・方法 |
| --- | --- | --- | ---: | --- |
| QA-01 | ローカルで登録・ログイン・表示名の確認・ログアウトができる | 認証。新規登録、誤パスワード401、ログインでCookie更新・表示名、ログアウト後旧Cookieも無効 | 58 | P・Node fetchでフォーム/セッション |
| QA-02 | 画像なし請求書を保存・取得でき、別のログインセッションには公開しない | API所有者。A新規201・一覧/詳細一致、B一覧空/404、未ログイン401、不正PNG422 | 81 | P・実PHP/DB、2アカウント |
| QA-03 | 旧pxと新mmの印影幅を区別して保存・取得し、不正なmmを拒否する | API寸法。旧px保持、新mm5/21/30等受理、縦長高さ超過・4/31/小数/文字列/null拒否、旧請求書不変 | 108 | P・各画像・新旧幅をJSON送信 |
| QA-04 | サーバー向けの設定なし・無効・不正・HTTPでは画面を開かない | サーバー設定。設定欠落/無効/不正JSON・DB名・HTTPは404空応答/セッションなし、有効HTTPSの画面・Cookieパス/Secure・設定値非表示 | 158 | H・PHP -n と一時ファイル、$_SERVER模擬 |

### その他の検証・補助スクリプト

以下は件数に含めない。独立したNodeテストコードの追加は行っていない。

| ID | ファイル・該当箇所 | 目的、実行条件・方法 | 検証範囲 |
| --- | --- | --- | --- |
| AUX-01 | [invoice-qa/invoice-host-check.php](invoice-qa/invoice-host-check.php) 1行 | 保護した検証用Web環境でGETしJSONのPHP版・pdo_mysql有無・statusを確認 | 実サーバー接続の手動診断。アサーション自動実行なし |
| AUX-02 | [invoice-qa/invoice-db-check.php](invoice-qa/invoice-db-check.php) 17・65・73・85行 | 保護した検証環境でGET ?check=1 が読込、確認コード付きPOSTは専用プローブテーブルへの合成値保存・再取得。接続設定が必要、承認済み検証DBのみで操作 | 実DB接続・読書きの手動診断。POSTはDBに書込。設定値は台帳に記録しない |
| AUX-03 | [scripts/diagnose-legacy-accounts.js](scripts/diagnose-legacy-accounts.js) 6行 | node scripts/diagnose-legacy-accounts.js "<合成DBの管理用フォルダ>" | 旧形式診断、読取専用、JSON出力。AREA-15から自動確認済み |
| AUX-04 | [scripts/create-account-migration-candidate.js](scripts/create-account-migration-candidate.js) 6行 | node scripts/create-account-migration-candidate.js "<合成DBのフォルダ>" "<割当確定済みJSON>" | 形式2候補を別の一時領域に作成、AREA-17から実CLI確認。AREA-18/19は処理の障害/入力条件確認 |
| AUX-05 | [scripts/issue-license.cjs](scripts/issue-license.cjs) 44行 | node scripts/issue-license.cjs --private-key "<テスト秘密鍵>" --public-key "<対応公開鍵>" --license-id "<一意のID>" --output "<新規出力>" | 発行ツール、KEY/LICから実CLI確認。秘密鍵・認証値を台帳に記録しない |
| AUX-06 | [scripts/start-electron.cjs](scripts/start-electron.cjs) 5行・[package.json](package.json) | npm start。実Electronの開発起動、手動確認用の専用プロファイルで利用 | 起動ラッパー、自動アサーションなし |
| AUX-07 | [scripts/build-win.cjs](scripts/build-win.cjs) 14行・[scripts/package-assets.cjs](scripts/package-assets.cjs) 15行・[electron-builder.yml](electron-builder.yml) | npm run build:win。依存導入済み環境でWindows x64 ZIP、publish never。ビルド中に公開鍵形式や開発鍵の混入拒否、ローカルフォント・アイコンへの置換を検査 | ビルド時の検査処理。ZIPの内容確認・展開起動・実配布版認証は別の検証。60件で再ビルドはしない |

scripts/development-license-public-key.cjs は開発用公開鍵の参照モジュール、invoice-qa/index.html は空のファイルで、いずれも独立した検証処理を持たない。

現行リポジトリに共通クラウドメニュー用の menu-headless.cjs は見当たらない。PROGRESS.md 21行に一時コピーでの確認記録がある。公開URL認証連携、クラウド請求書上書き、ロゴ・印影つき保存、縮小、PDF画像化による色確認などの過去の検証結果も同資料に残る。現在のリポジトリ内に当時の独立した再実行スクリプトが確認できない項目は、過去実績と現行の反復可能なテスト範囲を区別する。確認スクリプトの取り込み・追加は別途承認対象。依存 node_modules、ビルド生成物 dist および別のSFTP作業フォルダーは本体のテスト台帳の対象外。

## 5. 検証範囲と残件

| 機能 | 反復可能な自動確認の範囲 | 未検証・手動確認 |
| --- | --- | --- |
| 製品キー発行/認証 | KEYは実署名・発行ファイル、LICは画面/IPC/再起動を模擬し実検証・保持 | 通常の実ウィンドウで手動入力、開発版/配布版の認証分離、公開鍵の実ビルド組込と既存データを開く一連の実測 |
| 未認証デスクトップ・Web簡易版 | LICは購入済み表示、WEB-01は簡易版の旧px画像/印刷呼出 | 保存・一覧・マスターの制限、ショートカット、未認証IPC拒否、認証後同じ保存先で保存・読込を一連で確認する現行テストなし。過去のコード/操作確認記録とは区別 |
| ローカルDBと領域 | AREAは実SQLite・画像・所属検証、V/Iの画面・IPC模擬、EIは実IPCと画像付き請求書を保存 | 普段の画面での起動、ファイル/フォルダー選択、Windows標準ダイアログ、複数領域データの実ウィンドウ回帰（合成DB） |
| 旧形式の診断・移行 | AREA-15〜21の合成DB・CLI・障害検証 | 利用者の実データ移行は別工程 |
| バックアップ/復元 | AREA・RESTは実DB/画像/フォルダ/ハッシュ、実子プロセス中断、ダイアログは模擬。DONEは終了/再起動呼出の模擬 | UIからの実バックアップ・検証・復元・実アプリ再起動の全経路を再現する現行E2Eなし。配布ZIPでの空フォルダ復元も独立確認 |
| 画像加工・印影mm | IMG-01は実Electronの画素/透過/寸法と原画像、SEAL-01は実Electronのmm設定・高さ/プレビュー・旧px・記憶/再起動、WEB-01はChromeの印影設定・描画 | 通常の認証状態を経由した実ウィンドウでの手動操作、実機プリンターの画質・色再現性、第1工程第三者検証保留 |
| 画像IPC | IMG-02の実IPC・デコード・2原画像・再起動・履歴・バックアップ、幅のSQLite保存と画像参照維持、AREA-02/03/29の不正/失敗/旧画像/mm値 | 32MiB・3,200万画素の上限付近で多数登録した場合のメモリ・時間、登録途中の実アプリ終了、実機ストレージでの負荷。GIF等は新規原画像検査までで各形式の全登録/取得は未確認 |
| Webクラウド認証 | QA-01/04で実PHP認証/設定（HTTP/CLI）。WEB-01は模擬セッション。QA-IMG-WEB-01で実Chrome/PHP/DBの合成登録と共通メニューからのログイン、HEADER-01で模擬APIによるログアウト・状態表示 | 実PHPとChromeでのログアウト全経路の独立確認、公開URLの既定ファイル・公開認証は未確認。6-1〜6-4のBASIC認証・HTTPS・実環境調査記録、6-5の基本動作確認の利用者報告あり（認証を含む個別結果は未報告） |
| クラウド請求書保存 | QA-02/03で新規保存・本人取得・別アカウント取得拒否・画像不正と寸法。QA-IMG-06/07で画像参照・上書き・所有者/用途/高さ/欠落拒否・既存保持、QA-IMG-WEB-01で実Chrome/PHP/DBの画像付き保存・再読み込み・上書き・PDF、WEB-01で模擬APIの失敗時保護 | 旧Base64/1024px/256KiBの全境界、全未保存確認条件等は引き続き確認対象。GD・DB・設定値の実環境調査記録あり、画像登録・参照の実サーバー動作・負荷は6-5以降で確認 |
| 帳票・プレビュー・印刷 | WEB-01とSEAL-01はChrome/ElectronのCSS寸法・A4/B5・警告・PDF生成・画像存在、IMGは切り抜き画素比較。SEAL-02と拡張WEB-01は印影有無・サイズ・改ページのDOM比較。代表者未入力の発行者情報移動は解消し、PDFを画像化して目視も実施 | 最大印影と発行者文字の重なり・最終デザインは利用者確認待ち。計算（税率/丸め/利益/一式化等）、明細編集、全帳票条件、実際の印刷ダイアログ、実機の物理寸法・色は未検証範囲あり |
| 設定・共通ヘッダー・使い方 | AREA-28はバックアップUIのモックDOM、WEB-01/IMGは関連UI操作、HEADER-01/02で幅1440/560/360px・状態表示と座標（API/IPC模擬） | キーボード/フォーカス、設定→使い方の復帰、メニューバー、設定のプレビュー移動等の独立反復テストはなし。実ウィンドウとWeb実画面の手動確認 |
| Windows配布 | AUX-07にビルド時のコード内検査。過去の配布確認はPROGRESS.md | 現行ビルドZIPの展開起動、オフラインのフォント/アイコン、公開鍵の分離、同じ管理用フォルダ・復元を確認する独立自動テストなし |
| 後続工程 | 第4・5工程の検証用Web新画像保存構造・請求書参照は実装・ローカル結合検証済み | Web通常版の管理領域・マスター・画像連携、容量見直し、クラウドバックアップ/復元、デスクトップクラウド接続・同期、契約/決済/利用権限、不要画像自動削除等は未実装/保留（ROADMAP.md） |

### 重複・不足の棚卸し所見

2026-12-20の総点検による検証範囲の更新。上表の初期棚卸し後、QA-IMG-06/07とQA-IMG-WEB-01の追加により、実PHP/DBで画像組ID保存・上書き・本人限定/他利用者拒否・旧Base64保持・不正用途/高さ/ファイル欠落時の保護を確認済み。実Chrome/PHP/DBで合成登録・共通メニューからのログイン・画像登録・保存・再読み込み・再切り抜き・同じ請求書の上書き・PDF内画像を確認済み。WEB-01の模擬APIも拡張済み。HEADER-01/02で幅1440/560/360pxのヘッダー配置と状態表示を検証済み。6-1〜6-4の実サーバー環境調査・反映の記録はPROGRESS.mdにあり、6-5の認証済み操作、公開用認証の実配置、負荷・実機印刷は未確認。第4・5工程のWeb画像基盤と請求書参照は実装済みで、通常版マスター画像連携・容量見直し・同期は後工程。

- AREA-12とAREA-22-03/06は無効な前回IDを扱う。前者はVMで別の利用者設定保持、後者は形式別DB・保存と再起動まで検証する。
- KEY-01とLIC-01は発行鍵の受理を共に検証する。前者は発行物/上書き防止、後者は入力UI・認証状態と再起動（模擬）を扱う。
- AREA-05/07/24/25とREST群はいずれも復元を扱うが形式、対象領域、旧ジャーナル、実中断条件に差がある。IMG-02は大容量画像を加えて実IPC・DB・バックアップをまたぐ。
- AREA-02/03とIMG-02は画像参照検証の一部が重複する。AREAは多領域・旧DB・容量上限・障害注入、IMGは実Electronの画像取得・登録・再起動を扱う。
- QA-03とWEB-01は旧px/mmや物理高さの境界を双方で扱う。PHP APIとChromeの画面・印刷の異なる層を検証している。
- SEAL-01とIMG-01/02、AREA-29はmm設定の一部を重ねて検証する。SEAL-01は物理寸法/印刷保護/前回値、IMG-01は加工画素、IMG-02は実IPC/再起動/履歴、AREA-29は保存値の型・範囲と互換を扱う。
- 62件は保存/復元/所属の比率が高い。計算・明細・帳票の広範な仕様、公開Web認証と実サーバー、UI全体、実機印刷、負荷試験の反復確認は薄い。現状で不要と判断して削除するテストは確定していない。

### 手動・実環境確認の記録方法

手動の場合は日付、対象コミット/配布物、Web/実Electronの別、幅・OS・データ条件、操作手順と期待値、実結果、失敗再現・未確認をPROGRESS.mdへ記録する。実サーバーでは配置先・アクセス制限・検証DBの区別を記録し、認証情報の値は記録しない。実機プリンターではA4/B5、PDFと物理出力、印影mm/色/文字重なり、プリンター設定を記録する。過去の実行結果は維持する。

## 6. 今後のテスト変更時の管理

- テスト追加・変更・削除時にこの台帳のID、コード名、主分類、行番号、目的・期待値、環境、条件、模擬の有無、実行方法、分類件数、検証範囲と残件を該当箇所だけ更新する。既存IDの再割当を避け、削除・移動・分割した場合は理由・変更先・件数差を記録する。
- テストを実行した場合はPROGRESS.mdに対象コミットまたは作業差分、環境、コマンド、実行件数と成功/失敗/スキップ/未実施、確認された範囲を記録する。
- 仕様変更・今後のテスト追加候補は影響範囲と実装工程を確認・承認してから実施する。コードの検査のみの場合は実行実績を更新せず、テストコードの現状と未確認項目を記録する。

### 帳票品質検証方針

帳票の配置、寸法、改ページなどを変更する場合は、A4/B5、印影なしと各寸法（5/21/30mm、縦長・横長、旧px）、文字量、ロゴ併用、複数ページを含む関係条件を選び、DOM座標・寸法・ページ分割と印刷メディアの整合性を確認する。生成したPDFは全体をページ画像に変換し、文字の判読性、意図しない重なり、欠け、余白、表・フッターの配置と改ページを目視で確認する。変更前後は同じ合成データで比較し、ファイルの生成成功や画像の存在だけをもって品質確認済みとはしない。比較画像・確認範囲・未確認事項をPROGRESS.mdに記録する。画像化できない環境や実機プリンターの確認未実施は未確認とする。

## 7. Web配布準備の独立確認（2026-12-20）

アプリの77件とは別に、PowerShell 7.7.1および合成設定・一時フォルダーで配布準備を確認する。今回アプリの自動テストは追加・変更・再実行していない。HTMLの変更は発行者住所ラベル1箇所で、CSS・プレビュー生成・帳票配置は変更していない。

実行方法は開発用invoiceから `pwsh -NoProfile -File scripts/Prepare-WebDeployment.ps1 -Mode Check -DestinationRoot <public_htmlを含む一時フォルダー>`。表示された計画ハッシュを `-Mode Apply -ApprovedPlan <計画ハッシュ>` に指定し、合成の競合は `-ApprovedConflictPaths <相対パス>` を指定する。実際の配置先への反映テストは行わない。確認条件は以下のとおり。

- 明示一覧の共通67件・検証用71件・公開予定69件、PowerShell構文、VS CodeタスクJSONを確認。
- Checkの読み取り専用性、初回競合の停止、未承認/古い計画ハッシュの拒否、個別承認後のローカル配置、71件のSHA-256照合、合成設定・余剰保持、再実行時の一致、基準記録後の配布元のみ更新、配置先独自更新・削除の拒否を確認。
- 合成コピーのHTMLに未登録のJS参照を追加した場合と、ファイル配置位置にフォルダーがある場合の停止を確認。
- 最終更新対象のstyle.cssを別のファイルハンドルでロックして途中失敗を再現し、先に今回追加したファイルの復元処理（追加前の状態への戻し）、元のstyle.cssと余剰.htaccessの保持、配布記録の未作成を確認。プロセスの強制終了・別プロセスの同時書き込みによる復元失敗は未検証。
- 参照検査は静的な範囲。実ブラウザーでの表示、実環境の動的参照、VS Code画面からのタスク起動、実際のテストサーバー情報の反映は未確認。

### 初回実配置コピーの照合（2026-12-20）

その後、利用者承認済みの13件更新・4件追加をテストサーバー情報へローカル反映した。Check/Apply/再CheckをPowerShell 7.7.1で実行し、初回計画ハッシュ一致、承認対象集合一致、自動アップロード無効、配布元・配置先・状態記録のSHA-256 71件一致を確認。再確認は71一致・更新0・追加0・競合0・余剰/保全44件。配置先のHTMLローカル参照43件、CSS import 23件、PHP require/include 3件の存在を確認し、PHP 8.4.29で配置先PHP3件を `php -n -l <PHPファイル>` で構文検査して全件合格、UTF-8 BOMなし。既存189ファイルの事前・事後SHA-256比較で承認13件以外の176件不変、実行用4件と状態記録1件追加・削除0、SFTP設定3件不変。詳細はPROGRESS.mdを参照。実サーバー上の確認、実画面での確認、既存77件の再実行は今回未実施。

配置先のJS相対モジュール参照2件、検証用認証クライアント・PHP請求書/画像APIへの経路も静的に確認済み。Git操作時の改行変換警告についてはPROGRESS.mdを参照。

### 第6工程6-5の利用者報告（2026-12-20）

利用者から実サーバーへのアップロードおよび基本動作確認完了、「問題なさそう」との報告を受けた。個別のログイン/ログアウト・保存/読込/上書き・画像登録/再切り抜き/幅変更/再読み込み復元・既存請求書・PDF・失敗時保全・所有者分離の各結果は未報告のため、一律に合格としない。過去のローカル19件合格記録と実環境の利用者報告を区別する。詳細画像容量測定・上限最終確定は保留、現行暫定値のまま。今回自動テストを追加・変更・再実行していない。

配置先のみのdocument.css印影位置調整、cloud-invoices.js保存成功文言短縮は差分をコード確認した。保存成功文言の該当既存テストは「新規保存しました」「上書き保存しました」の部分一致で、短縮後も静的には一致するが実行は未確認。CSSを共通ソースへ取り込む場合はWeb/Electron、ロゴ有無、印影寸法、A4/B5・PDFの重なり/視認性を確認する。既存の77件の台帳・過去の合格記録は変更しない。クラウド管理領域実装の検証候補は本人/他アカウントのマスターCRUD・履歴/画像保持・ログイン切替の保護・保存失敗・未ログイン/Web簡易版/Electronの既存挙動。具体的なテスト追加は実装工程の承認後に確定する。

### 利用者調整の共通ソース取り込み後の関連検証（2026-12-20）

開発用f35b08dから承認済みのCSS2宣言・JS1行だけ取り込み、配布先との2件・全71件SHA-256一致。Node v26.14.0、専用プロファイル、合成データで既存WEB-01・SEAL-01/02のみ実行。`INVOICE_QA_CHROME` はC:/Program Files/Google/Chrome/Application/chrome.exe、`INVOICE_LAYOUT_ARTIFACT_DIR` はOSの一時フォルダーに設定。`node --test cloud-auth-qa/seal-height-headless.cjs` 1件合格（画像登録・新規保存・上書き成功文言確認、印影/画像参照・PDF・帳票比較）。`node --test --test-concurrency=1 test/seal-width.test.js` 2件中1件合格、1件失敗。SEAL-02の48条件中A4/B5・ロゴあり・80明細・短い発行者情報・30mm正方形/15mm×30mm縦長の4条件で明細表と印影が重なった（画面4、印刷媒介4、計8指摘）。他の帳票比較条件は合格。

一時fixtureにて旧2宣言と現在CSSを同一合成データ・同一Electronで比較。ロゴなしは位置維持、旧位置のロゴありは明細表へ重ならず、新位置では約9.84 CSS px（約2.6mm）の重なり。PDF34件・全70ページをWindows PDFレンダラーでPNG化・一覧目視し、代表ページを拡大して備考見出しへの重なりを確認。利用者指定位置は維持し未解消課題として記録、独自再調整は未実施。成果の根拠と一時出力はPROGRESS.md参照。今回3件中2合格1失敗、台帳77件と過去合格記録は維持、テストの追加/変更、他74件の再実行なし。実サーバー個別確認・実機プリンターは未確認。

## 8. クラウド管理DB・API基盤（2026-12-20）

`cloud-auth-qa/qa-masters-flows.cjs` に実PHP/DB/HTTP結合テスト8件を追加。現在のテスト台帳は従来77件＋8件＝85件（親1件・子6件を含む、末端84件）。既存回帰65件、PHP/DB独立19件（既存11・新規8）、実Chrome/PHP/DB1件の構成。今回の対象19件は新規8件と関連する既存認証/請求書4件・画像/画像参照7件で全件合格、失敗・スキップ0。全85件の再実行は行っていない。印影の重なりの既知課題は維持。

| ID | 確認条件 |
| --- | --- |
| QA-MASTER-01 | 未認証・CSRF不一致・直接URL・任意account_id指定拒否 |
| QA-MASTER-02 | 取引先新規・取得・更新、本人一覧、他者編集/削除/取得拒否、古いrevision拒否 |
| QA-MASTER-03 | 発行者・複数口座の一括保存、口座番号の先頭ゼロ・順序・画像参照保持、他者/用途違い拒否 |
| QA-MASTER-04 | 一括操作途中の他者口座ID重複と不正項目・口座重複で更新全体を復元 |
| QA-MASTER-05 | 本人の空業務設定取得・登録・更新・初期化、別人との分離、未承認キー・古いrevision拒否 |
| QA-MASTER-06 | 不正ID・空名称・文字列長・容量・不正JSON・Content-Type・cursor拒否 |
| QA-MASTER-07 | マスター変更・口座削除・発行者/取引先削除後も既存請求書・元の画像組および画像取得を保全、他者の取得拒否 |
| QA-MASTER-08 | 本人の102レコードの一覧カーソル、重複・欠落なし、他者一覧0件 |

実行環境は既存常設ローカル検証環境のPowerShell 7.7.1、PHP 8.4.29、MySQL 8.4.13.1、Node v26.14.0、専用一時DB・合成アカウント/請求書/PNG。`runs/qa-20261220-170106-842b1cd7/logs/` に結果を保存。初期4テーブルに合成5レコード（アカウント・請求書・資産2・画像組）を入れ、`qa-masters.sql` を2回適用。全8テーブルの存在と元レコードのSHA-256相当の比較値一致を確認。テスト後の3回目再適用でも既存・管理データ160レコードの比較値不変。PHP2件の構文検査・BOMなし、配布確認72件を実施。MariaDB 10.11/PHP 8.2実機での適用・画面接続は未確認。

実行方法（既存の検証環境の初期化関数を利用し、新規専用DBへだけSQLを適用）:

```powershell
. '..\ローカル検証環境\Invoke-InvoiceQA.ps1' -Action Functions
$qa = Start-InvoiceQa
try {
    Initialize-InvoiceQa $qa
    $previous = $env:MYSQL_PWD
    try {
        $env:MYSQL_PWD = $qa.rootPassword
        Get-Content (Join-Path $script:repo 'cloud-auth-qa/qa-masters.sql') -Raw | & "$script:mysqlDir\bin\mysql.exe" --no-defaults --protocol=TCP -h 127.0.0.1 -P $qa.dbPort -u root invoice_cloud_auth_qa
        if ($LASTEXITCODE -ne 0) { throw '管理SQLの適用失敗' }
    } finally { $env:MYSQL_PWD = $previous }
    Invoke-InvoiceQaTests $qa -Tests @('qa-masters-flows.cjs','qa-flows.cjs','qa-images-flows.cjs')
} finally { Stop-InvoiceQa $qa }
```

実際の検証時は初回適用前に合成レコードを作成し、再適用前後の比較を追加実行した。ローカル検証環境の起動スクリプト本体、実DB設定、配布先は変更していない。

### 重複JS退避の確認（2026-12-20）

利用者承認後、実際のローカル配置コピーで配布確認を実行し前回ハッシュ・71件・状態記録一致、競合0・余剰44件、自動アップロード無効を確認。重複フォルダーを除く公開階層のHTML/CSS/JS/PHP/旧HTML 143件の静的参照を確認し、重複階層への参照を検出しなかった。公開領域外への移動後、退避した43件の全SHA-256と集合ハッシュ一致、その他151件不変、配布元・正規配置・状態記録71件一致を確認。再確認は71一致・更新0・追加0・競合0・余剰/保全1（.htaccess）、HTML参照43・CSS参照23・PHP参照3・JS相対モジュール参照2に欠落なし。利用者調整5件一致。復元手順と退避先はPROGRESS.mdに記録。今回は復元操作・実サーバー操作・外部URL/動的参照の実行・全自動テスト再実行は行っていない。


## クラウド管理第2工程（2026-12-20）

新規テスト1件を追加し、台帳は85+1=86件（親1件・子6件を含む、末端85件）。既存回帰65件、PHP/DB独立19件、実Chrome/PHP/DB2件。今回対象5件合格。

| ID・ファイル | 確認範囲 | 結果 |
| --- | --- | --- |
| QA-MASTER-WEB-01 `cloud-auth-qa/qa-masters-browser.cjs` | 実Chrome/PHP/MySQL・合成2アカウント。未ログイン下書き引継ぎ、新規空データ、読込中/失敗/再取得/成功、既存UI制限、CRUD・2口座の登録/並べ替え一括保存・業務設定取得/更新、101件取得、revision競合、失敗キャッシュ保全、旧応答の遅延・切替、未保存取消/保存失敗/保存/破棄、保存中の認証切れと本人復元 | 合格1 |
| `cloud-auth-qa/qa-image-browser.cjs` | 実Chrome/PHP/DB、画像参照の新規保存・再読込・再切り抜き・上書き | 合格1 |
| `cloud-auth-qa/header-layout-headless.cjs` | Chrome QAログイン/ログアウト・簡易版、Electron購入前後の利用条件・ローカル保存・レスポンシブ、両環境のクラウド専用条件不成立を明示確認 | 合格2 |
| WEB-01 `cloud-auth-qa/seal-height-headless.cjs` | 実Chrome・画像保存/再読込・印刷保護・簡易版等 | 合格1（初回はChromeパス不一致で起動失敗、実パス指定で再実行合格） |

既存専用ローカル検証環境（PHP 8.4.29、MySQL 8.4.13.1、Node v26.14.0）を使用。第1工程と同じ一時DB初期化手順で `qa-masters.sql` を適用し、`Invoke-InvoiceQaTests $qa -Tests @('qa-masters-browser.cjs','qa-image-browser.cjs')` を実行した。`runs/qa-20261220-180613-a25fe459/logs/` に初回実行結果を記録。追加確認の再実行 `runs/qa-20261220-180934-6b769018/logs/` では認証切れ後に旧リクエストのCookie更新が競合しログインのCSRF不一致403で1件失敗。旧通信のAbortControllerによる中断と、未ログイン時のログイン403に限るCSRF再取得・1回再送を実装。合成403の再試行確認を追加し、最終再実行ログは `runs/qa-20261220-181248-41d3c4f5/logs/`（管理・画像2件合格）。関連Chrome/Electron回帰3件も最終再実行で合格。Chrome実行ファイルは `INVOICE_QA_CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe` を指定。管理通信異常と遅延はブラウザーのfetchで合成し、通常通信は実PHP/MySQLを使用。関連回帰は `node --test --test-concurrency=1 cloud-auth-qa/header-layout-headless.cjs` 相当と `node --test cloud-auth-qa/seal-height-headless.cjs`。PHP index.php構文検査、配布Checkの73件（64一致、7更新、2追加、競合1、余剰1）も確認。実サーバー、全自動テスト再実行、管理画面接続、ページ終了後の下書き復元、既知の印影重なり解消、画像容量性能測定は未実施。

## クラウド管理第3工程（2026-12-20）

新規テスト1件を追加し、テスト台帳は86+1=87件（親1件・子6件を含む、末端86件）。既存回帰65件、独立PHP/DB19件、実Chrome/PHP/DB3件。今回の関連テストは次のとおり。最終結果は17件合格、失敗0、スキップ0。

| テスト | 確認範囲 | 件数 |
| --- | --- | ---: |
| QA-ISSUER-WEB-01 `cloud-auth-qa/qa-issuer-browser.cjs` | 実Chrome/PHP/MySQL、本人2アカウント、発行者2件、複数口座の追加/編集/削除、一括保存、未保存編集での閉鎖・アカウントメニュー操作防止、通信失敗、入力不備422、更新競合409/ロールバック、認証切れ・本人再ログイン、画像参照・寸法・保存済み請求書の保全 | 1 |
| QA-MASTER-WEB-01 `cloud-auth-qa/qa-masters-browser.cjs` | 第2工程の通信・セッション境界回帰。事業・個人管理タブのみの利用条件を追加確認 | 1 |
| QA-IMG-WEB-01 `cloud-auth-qa/qa-image-browser.cjs` | 既存請求書単体の画像参照・保存・再切り抜き・上書き | 1 |
| HEADER-01/02 | 実Chrome Web簡易版、Electron購入前後の利用条件・保存 | 2 |
| IMG-01 `test/issuer-image.test.js` | 実Electronで既存発行者画面・画像加工・請求書スナップショット | 1 |
| IMG-02 `test/storage-image-ipc.test.js` | 実Electron・SQLiteの発行者保存、再起動、画像参照・履歴・バックアップ | 1 |
| `test/storage-areas.test.js` の関連4親テスト | 別領域の発行者・口座、旧顧客保持、形式2の外部キー・ロールバック、形式1/2の起動・保存（子6件含む） | 10 |

専用ローカル検証環境 PHP 8.4.29 / MySQL 8.4.13.1 / Node v26.14.0 を使用し、第1工程と同じ一時DB初期化・qa-masters.sql適用手順で `Invoke-InvoiceQaTests $qa -Tests @('qa-issuer-browser.cjs','qa-masters-browser.cjs','qa-image-browser.cjs')` を実行。初回ログは `runs/qa-20261220-183948-bbd1fa8a/logs/`。入力不備、失敗・読込中タブ制限の追加確認は `runs/qa-20261220-184324-fb930d68/logs/` で再実行し両テスト合格。合成アカウント・画像・故障応答、alert/confirmの模擬を使用した。

関連Electron/Chrome回帰は `node --test --test-concurrency=1 test/issuer-image.test.js cloud-auth-qa/header-layout-headless.cjs`、`node --test test/storage-image-ipc.test.js`、`node --test --test-name-pattern '別領域の発行者や口座|旧形式の複数領域|形式2のSQLite保存|形式1・2は起動時' test/storage-areas.test.js` を実行。Web用Chromeは INVOICE_QA_CHROME に実行ファイルの実パスを指定した。全自動テストの再実行、実サーバー、マスター画像操作、取引先操作、請求書へのマスター適用は未実施。既知の印影重なりと画像容量性能測定の保留は維持。

## クラウド管理第4工程（2026-12-21記録補完）

台帳87+1=88件（親1件・子6件を含む、末端87件）。既存回帰65件、独立PHP/DB19件、実Chrome/PHP/DB4件。

| ID・実行ファイル | 検証範囲・方法 | 記録 |
| --- | --- | --- |
| QA-ISSUER-IMG-WEB-01 `cloud-auth-qa/qa-issuer-images-browser.cjs` | 実Chrome・PHP/MySQL、合成アカウント、発行者ロゴ・印影登録・再切り抜き・幅変更・参照履歴・セッション境界。ダイアログ・故障応答は模擬 | 1合格 |
| QA-ISSUER-WEB-01、QA-MASTER-WEB-01、QA-IMG-WEB-01 | 既存画面・通信・請求書画像参照の回帰 | 各1合格 |

2026-12-20 19:43の `runs/qa-20261220-194344-5eced915/logs/` の各ログで4件合格・失敗0・スキップ0を確認。第1工程の専用DB初期化・qa-masters.sql適用手順で `Invoke-InvoiceQaTests $qa -Tests @('qa-issuer-images-browser.cjs','qa-issuer-browser.cjs','qa-masters-browser.cjs','qa-image-browser.cjs')` を使用する。f02e856の実行用73ファイルすべてと当該実行コピーの内容を照合済み（29件はバイト一致、44件は改行差のみ）。記録補完の再実行なし。実サーバー・実機印刷・性能測定・印影の重なり解消は未確認または保留。

## クラウド管理第5工程（2026-12-21）

テスト台帳88+1=89件（親1件・子6件を含む、末端88件）。既存回帰65件、独立PHP/DB19件、実Chrome/PHP/DB5件。追加1件、既存のQA-MASTER-WEB-01・QA-ISSUER-WEB-01の取引先タブ期待値とHEADER-02のローカル顧客保存・失敗時保全を更新。

| ID・テスト | 検証方法・範囲 | 件数 |
| --- | --- | ---: |
| QA-CUSTOMER-WEB-01 `cloud-auth-qa/qa-customer-browser.cjs` | 実Chrome・PHP/MySQL、合成2アカウント、既存画面の登録・検索・更新・削除、101件取得、再読み込み・ログアウト再ログイン、空名称と不正長、通信失敗/削除失敗、revisionの競合、未保存の閉鎖・タブ移動・ログアウト防止、認証切れと本人復元、他者の取得・更新404、保存済み請求書スナップショットの維持。確認ダイアログと通信失敗は模擬 | 1 |
| QA-MASTER-WEB-01、QA-ISSUER-WEB-01、QA-ISSUER-IMG-WEB-01 | 実Chrome/PHP/MySQL、管理通信・発行者・発行者画像の関連回帰 | 3 |
| HEADER-01/02 | Chrome簡易版・Electronの利用条件、Electronの合成IPCへの顧客保存・失敗時フォームとデータ保持 | 2 |
| `test/storage-areas.test.js` の顧客および形式2 SQLite保存 | 領域所属・検索・選択・保存スナップショット、実SQLiteの既存データとロールバック | 4 |

常設ローカル環境の第1工程と同じ専用DB初期化・qa-masters.sql適用手順で `Invoke-InvoiceQaTests $qa -Tests @('qa-customer-browser.cjs','qa-masters-browser.cjs','qa-issuer-browser.cjs','qa-issuer-images-browser.cjs')` を使用。初回実行 `runs/qa-20261221-005619-290dcf9d/logs/` で新規テストのリロード待ち不足を検出し、待機条件を修正。再実行 `runs/qa-20261221-005905-bed7c856/logs/` は新規1件合格。別アカウントの直接取得・更新拒否、復元した編集がある場合の明示ログアウト防止を追加した最終実行は `runs/qa-20261221-010216-071f217b/logs/`。

関連回帰は `node --test --test-name-pattern '顧客|形式2のSQLite保存' test/storage-areas.test.js` と `node --test --test-concurrency=1 cloud-auth-qa/header-layout-headless.cjs`。Electronの追加確認で形式1のownerIdと形式2のareaIdを区別する期待値へ修正後、ヘッダー2件合格。領域・SQLite4件合格。全件再実行、実サーバー、ページ終了後の保留復元、請求書へのクラウドマスター適用、実機プリンターは未検証。

最終個別結果は10件合格（全対象、スキップ0）。上記最終グループの発行者・口座テストのみログアウト待ちタイムアウトが一度発生した。取引先編集なしの前提確認と失敗時の状態診断を既存テストへ追加し、`runs/qa-20261221-010509-35a0f835/logs/qa-issuer-browser.cjs.log` の単独再実行で合格した。タイムアウトの原因は未特定。発行者処理の変更はなし。

## クラウド管理第6工程（2026-12-21）

台帳89+1=90件（親1件・子6件を含む、末端89件）。既存回帰65件、独立PHP/DB19件、実Chrome/PHP/DB6件。追加1件、既存QA-CUSTOMER-WEB-01、QA-ISSUER-WEB-01、QA-MASTER-WEB-01をマスター選択の利用条件に合わせて更新し、QA-ISSUER-WEB-01に明示ログアウト中の旧401の再現を追加した。

| ID・テスト | 検証範囲・方法 | 件数 |
| --- | --- | ---: |
| QA-INVOICE-MASTER-WEB-01 `cloud-auth-qa/qa-invoice-masters-browser.cjs` | 実Chrome/PHP/MySQL、合成2アカウント。発行者・顧客・複数口座の実画面選択、検索・コピー・他の発行者の口座拒否、口座解除、画像組IDと原画像参照・mm/旧px、個別編集、画像再登録なし、取得失敗・遅延中編集・他アカウントへの切替後の旧応答拒否、新規保存・上書き・再読み込み、請求書再切り抜きとマスターの独立、マスター変更と削除後の履歴保持、旧Base64・マスター不存在、保存失敗と以前のデータ保持。他者のID取得拒否。通信異常・遅延・確認ダイアログは模擬 | 1 |
| QA-ISSUER-WEB-01、QA-MASTER-WEB-01、QA-CUSTOMER-WEB-01、QA-ISSUER-IMG-WEB-01、QA-IMG-WEB-01 | 実Chrome/PHP/MySQL、認証・管理通信・発行者/口座・顧客・マスター画像・請求書画像保存の回帰、旧401競合の模擬 | 5 |
| HEADER-01/02、IMG-01/02 | 実Chrome/実Electron、簡易版と認証後の利用条件、画像加工・発行者適用・画像専用IPC、SQLite保存・再起動・履歴・バックアップ。ヘッダーの認証/保存は模擬 | 4 |
| `test/storage-areas.test.js` 関連4件 | 合成領域、既存顧客・検索、他領域発行者/口座の適用拒否と請求書スナップショット維持 | 4 |

第1工程と同じ常設専用DB初期化・qa-masters.sql適用で `Invoke-InvoiceQaTests $qa -Tests @('qa-invoice-masters-browser.cjs','qa-issuer-browser.cjs','qa-masters-browser.cjs','qa-customer-browser.cjs','qa-issuer-images-browser.cjs','qa-image-browser.cjs')` を実行。初回 `runs/qa-20261221-011225-f1d97d11/logs/` で5件合格、発行者回帰1件がログアウト待ちタイムアウト。PHPログのセッションPOST 200直後の画像GET 401を根拠に、明示ログアウト時の旧通信中断・中断応答拒否を追加。最終の専用DB実行 `runs/qa-20261221-011614-7c358893/logs/` で旧401を再現する模擬処理と旧px、旧アカウントの遅延応答を追加して確認した。

関連のElectron/Chromeは `node --test --test-concurrency=1 test/issuer-image.test.js test/storage-image-ipc.test.js cloud-auth-qa/header-layout-headless.cjs`、領域関連は `node --test --test-name-pattern '顧客|別領域の発行者や口座' test/storage-areas.test.js` を実行し、各4件合格。セッション対策後にHEADER-01/02を再実行し2件合格。全90件の再実行、実サーバー、実機印刷は未実施。

最終個別結果は対象14件合格・失敗0・スキップ0。最終専用DB実行は6件すべて合格し、明示ログアウトの旧401再現条件も合格した。テスト専用PHP/MySQLを停止し、一時ドライブ割当を解除した。実データ・通常の保存プロファイル・サーバーへの反映はなし。

## 第7-1工程 統合検証（2026-12-21、b87f2d3）

台帳90件（末端89件、親1件・子6件を含む）を全実行し、89合格・1不合格・スキップ0。

| 分類 | 件数 | 合格 | 不合格 |
| --- | ---: | ---: | ---: |
| 既存回帰（Node、Electron、Chrome） | 65 | 64 | 1 |
| 独立PHP/MySQL API結合 | 19 | 19 | 0 |
| 実Chrome/PHP/MySQL画面結合 | 6 | 6 | 0 |

既存回帰コマンドは `node --test --test-concurrency=1 test/*.test.js cloud-auth-qa/seal-height-headless.cjs cloud-auth-qa/header-layout-headless.cjs`。ログは `C:/Users/takas/AppData/Local/InvoiceQA/integration-7-1-20261221-112009/node-regression.log`。不合格はSEAL-02のA4/B5ロゴあり複数ページでの30mm正方形・縦長印影と明細表の重なり（プレビュー・印刷8指摘）。過去の既知不具合と条件が一致し、利用者方針により保留。

PHP/DBは常設専用環境で `qa-flows.cjs`、`qa-images-flows.cjs`、`qa-masters-flows.cjs`、`qa-image-browser.cjs`、`qa-masters-browser.cjs`、`qa-issuer-browser.cjs`、`qa-issuer-images-browser.cjs`、`qa-customer-browser.cjs`、`qa-invoice-masters-browser.cjs` を実行。ログは `runs/qa-20261221-112053-6a23d43f/logs/`。全25件合格、ログアウト待ちタイムアウト再発なし。同ログフォルダーの `sql-safety.txt` に初回・再適用時の合成7レコード、最終3回目の合成431レコード・8テーブル構造不変、外部キー10制約、一意索引の確認結果を保存。実環境MariaDBのSQL実行は未確認。

## 第7-2工程 ローカル配布照合（2026-12-21）

第7-1工程の合格・既知不合格記録を採用し、全体回帰の再実行なし。配布スクリプトで承認済み14更新・2追加と状態記録を正常反映。73件全SHA-256一致、Check更新0・追加0・競合0・参照欠落0、既存179ファイルの内容不変（承認外変更・削除0）、配置先PHP4件の構文検査合格・BOMなし、自動アップロード無効の維持を確認。実サーバーアップロード・SQL適用・実環境操作は未実施。

## 第7-5工程追加対応：請求先編集用コピー（2026-12-21）

台帳90+1=91件（親1件・子6件を含む、末端90件）。既存回帰65件、独立PHP/DB19件、実Chrome/PHP/DB7件。新規実行用ファイルなし、テスト用1ファイルを追加。

| テストID・ファイル | 今回の検証範囲 |
| --- | --- |
| QA-META-EDIT-WEB-01 `cloud-auth-qa/qa-meta-edit-browser.cjs:12`（新規1件） | 実Chrome/PHP/MySQL、合成2アカウント、入力と確定済みメタの分離、リアルタイム・確定時プレビュー、取消・×・Esc・背景クリック、未変更時確認なし、保存・印刷・切替阻止、確定後保存と再読込、設定の永続化、認証切れ後の別人分離・本人専用復元。確認ダイアログと印刷呼出は模擬。 |
| QA-INVOICE-MASTER-WEB-01、QA-IMG-WEB-01 | 実Chrome/PHP/DB、顧客・発行者・口座・画像適用を編集用コピーで検証し、確定前の本体保護と確定後の画像参照保存・再切り抜き・履歴保持を確認。 |
| QA-MASTER-01〜08 | 実PHP/DB。QA-MASTER-05を新設定の保存・取得・別アカウント分離・不正値拒否に拡張。 |
| HEADER-01/02、WEB-01、SEAL-01、IMG-01/02 | 実Chrome/Electron。簡易版設定の再読込、デスクトップ設定保存・再読込（IPC模擬）、顧客選択取消、印影幅確定前の本体・前回値保持、確定後のmm/PDF・画像回帰。 |
| 領域関連5件（`test/storage-areas.test.js`） | 顧客・発行者選択回帰と実SQLite形式2の環境設定保存・復元、保存失敗時の保護。既存VMテストには編集用メタの入口を与え、画面の分離は実Chrome/Electronで検証。 |

対象22件の最終個別結果は22合格・0不合格（PHP/DB 8、実Chrome/PHP/DB 3、Chrome/Electron 6、領域関連5）。全台帳の再実行は次の取引先登録機能後。SEAL-02は既知の印影重なりにつき今回未実行。最終4件の再確認（HEADER-01/02・WEB-01・SEAL-01）も合格。

実行コマンド（PowerShell、Chromeのパスは既存 `INVOICE_QA_CHROME` を利用）：

- `node --test --test-name-pattern '顧客|別領域の発行者や口座' test/storage-areas.test.js`
- `node --test --test-name-pattern '形式2のSQLite保存は外部キー' test/storage-areas.test.js`
- `node --test --test-concurrency=1 --test-name-pattern 'Electron seal mm|Chrome header|Electron header|QA seal initial|Electron issuer crops|binary image IPC' test/seal-width.test.js test/issuer-image.test.js test/storage-image-ipc.test.js cloud-auth-qa/header-layout-headless.cjs cloud-auth-qa/seal-height-headless.cjs`
- 専用ローカル環境の `Invoke-InvoiceQA.ps1 -Action Functions` を使用し、起動・専用DB初期化・qa-masters.sql適用後、 `Invoke-InvoiceQaTests $qa -Tests @('qa-meta-edit-browser.cjs','qa-invoice-masters-browser.cjs','qa-image-browser.cjs','qa-masters-flows.cjs')` を実行、終了時に停止。ログは `runs/qa-20261221-180736-6aa7d519/logs/`。

実サーバーへの今回の反映、実ウィンドウの手動操作、実機印刷、ページ終了後の保留復元は未確認。取引先直接登録は次工程。

## 第7-5工程追加対応：編集画面からの取引先マスター登録（2026-12-21）

基準b8de488。既存テスト3件を拡張。台帳91件（末端90件、親1件・子6件を含む）で増減なし。対象は次の9件。

| テストID・ファイル | 検証範囲 | 件数 |
| --- | --- | ---: |
| QA-META-EDIT-WEB-01 `cloud-auth-qa/qa-meta-edit-browser.cjs` | 編集用コピーと設定の既存検証に加え、実Chrome/PHP/MySQLの合成2アカウントで未ログイン制限、必須項目、6項目の登録、連打防止、既存ID関連付け、同名確認・取消・新規登録、既存マスター保全、確定と取消、API不正入力、応答消失後の再照合、遅延応答後の別編集への混入防止、認証切れと本人復元、再ログインでの永続登録・所属分離を検証。確認ダイアログと通信障害は模擬。 | 1 |
| QA-CUSTOMER-WEB-01 | 既存の取引先管理画面、検索・CRUD、ページング・所有者と失敗保護の実Chrome/PHP/MySQL回帰。 | 1 |
| HEADER-01/02 `cloud-auth-qa/header-layout-headless.cjs` | Web簡易版・製品キー未認証時の制限、認証済みElectronの保存失敗時入力保持・ロールバック、成功後の取消、狭い幅でボタンの座標・重なり、従来の設定・保存・編集用コピー。認証・保存IPC等は模擬。 | 2 |
| IMG-02 `test/storage-image-ipc.test.js` | 既存の実Electron・preload・SQLite専用フォルダーのテストに、編集中の顧客情報の登録、重複抑止、取消と請求書本体保護、プロセス再起動後の顧客復元を追加。ライセンス状態と確認ダイアログは模擬。 | 1 |
| AREA-04/06/09/13 | 既存の領域・顧客・請求元の所属制限、旧形式のデータ保護回帰。 | 4 |

実行方法：

- `node --test --test-concurrency=1 cloud-auth-qa/header-layout-headless.cjs test/storage-image-ipc.test.js`
- `node --test --test-name-pattern '顧客|別領域の発行者や口座' test/storage-areas.test.js`
- 常設ローカル専用環境の `Invoke-InvoiceQA.ps1 -Action Functions` で起動・専用DB初期化・qa-masters.sql適用後、`Invoke-InvoiceQaTests $qa -Tests @('qa-meta-edit-browser.cjs','qa-customer-browser.cjs')`。さらにAPI不正入力の条件を追加して `qa-meta-edit-browser.cjs` 単独実行。終了時に停止。

全91件の回帰、実サーバーへの反映、実ウィンドウの手動操作、実機印刷、複数端末の同時新規登録競合は未検証。DBへの顧客名一意制約は追加していない。結果不明の登録IDは同一ページの本人別メモリで保持する。ページを閉じた場合は登録前の本人一覧再照合で確認する。

最終個別結果は対象9件全件合格・不合格0・スキップ0。内訳は実Chrome/PHP/MySQL 2件、Chrome/Electron/SQLite関連3件、領域関連4件。QA-META-EDIT-WEB-01は追加した不正入力条件の単独再実行も合格。実PHP/MySQLログは `runs/qa-20261221-204028-89c61356/logs/`（2件）と `runs/qa-20261221-204249-1f951b8a/logs/`（最終1件）。同一テストの再実行は台帳・対象件数に重複計上しない。

## 第7-5工程追加対応：請求書設定の4タブ化（2026-12-21）

基準2a429d5。既存7ファイルのテストをUI構造に合わせて更新、台帳91件（末端90件、親1・子6）で増減なし。関連8件合格、不合格・スキップ0。

| テストID | 今回の確認範囲 | 件数 |
| --- | --- | ---: |
| QA-META-EDIT-WEB-01（qa-meta-edit-browser.cjs） | 実Chrome/PHP/MySQLで初期タブ・フォーカス、矢印/Home/End、全入力項目の保持、非表示タブを含む一括適用・永続保存、取消・プレビュー設定、取引先登録・セッション境界の回帰。 | 1 |
| QA-INVOICE-MASTER-WEB-01（qa-invoice-masters-browser.cjs） | 発行者・口座の別タブ操作、所属関係、顧客選択、画像参照・再切り抜きと過去請求書保全、保存失敗保護。 | 1 |
| QA-IMG-WEB-01（qa-image-browser.cjs） | 発行者情報タブで既存のロゴ・印影登録、再切り抜き・幅指定・参照ID保存の回帰。 | 1 |
| HEADER-01/02（header-layout-headless.cjs） | 実Chrome/Electron、1440/560/360pxの共通画面、簡易版の4パネルの座標・横はみ出し・共通フッター、全タブの取消・確定時反映、既存設定の操作と認証前後の制限、登録ボタンが全入力欄の後にあること。IPC/HTTP応答は模擬。 | 2 |
| WEB-01、SEAL-01、IMG-02 | 発行者情報タブからの既存画像・印影寸法確定、旧形式・プレビュー・PDF・実SQLiteの保存と再起動、取引先登録の回帰。 | 3 |

実行コマンド：`node --test --test-concurrency=1 --test-name-pattern 'Chrome header|Electron header|Electron seal mm|QA seal initial|binary image IPC' cloud-auth-qa/header-layout-headless.cjs test/seal-width.test.js cloud-auth-qa/seal-height-headless.cjs test/storage-image-ipc.test.js`。全タブ取消の条件追加後、`node --test --test-name-pattern 'Chrome header' cloud-auth-qa/header-layout-headless.cjs` も合格（対象件数には重複計上しない）。Chromeのパスは既存INVOICE_QA_CHROMEを利用。

実PHP/DBは常設専用環境で既存スクリプトを使い、専用DB初期化とqa-masters.sql適用後、`Invoke-InvoiceQaTests $qa -Tests @('qa-meta-edit-browser.cjs','qa-invoice-masters-browser.cjs','qa-image-browser.cjs')`。ログ `runs/qa-20261221-210136-e4f04cac/logs/`、終了時停止。既存入力・操作IDの維持を基準HTMLのID一覧と照合。利用者によるCSS手動調整、実ウィンドウでの目視・実サーバー・全体回帰・既知SEAL-02は未実施。

## 第7-5工程追加対応：請求書画像操作の共通化（2026-12-21）

基準6e0a0c9、利用者のmodal.css調整を保全。新規テスト1件、既存QA-IMG-WEB-01・SEAL-01を更新。台帳92件（末端91件、親1件・子6件を含む）。関連18件の最終個別結果は全18件合格、不合格・スキップ0。全体回帰は未実施。

| テストID | 検証範囲 | 件数 |
| --- | --- | ---: |
| IMG-INVOICE-01 `test/invoice-images.test.js`（新規） | 実Electron・実preload/画像IPC・専用SQLite。合成ロゴ/印影の画像カードの実DOM表示・登録・差し替え・参照解除・再切り抜きと原画像照合、寸法だけの変更、全タブ適用・取消と二方式プレビュー、登録エラー、遅延IPCとロゴ/印影の操作抑止、適用・保存・印刷保護、発行者変更・取消後の旧応答、元画像なしの画像表示、発行者マスター・過去の請求書保全、プロセス再起動後の画像・寸法復元。ライセンス状態とIPC遅延は模擬、ファイル選択はDataTransfer。 | 1 |
| QA-IMG-WEB-01（拡張） | 実Chrome/PHP/MySQL。画像カード、連続登録、タブ切替、再切り抜き・幅・参照ID保存、削除と取消、差し替え・失敗、確定時プレビュー、認証切れ・同一本人の再ログイン復元。通信失敗・確認ダイアログは模擬。 | 1 |
| QA-INVOICE-MASTER-WEB-01、QA-META-EDIT-WEB-01 | 実Chrome/PHP/MySQL。発行者・口座・取引先の選択、画像参照の履歴と所有者・遅延通信保護、編集用コピーとプレビュー設定、認証切れの回帰。 | 2 |
| HEADER-01/02、WEB-01、SEAL-01 | Chrome/Electron。簡易版・利用権限、印影幅・旧px・高さ・PDFの既存回帰。認証/一部IPC・HTTP応答は模擬。 | 4 |
| IMG-01/02 | 実Electron・画像加工・実IPC/SQLite・発行者マスター・既存画像参照と再起動・バックアップ回帰。 | 2 |
| AREA関連8件 | 画像IPCの所属・用途、旧SQLite埋め込みDataURL、領域・顧客・請求元の適用制限、旧px/mm互換。 | 8 |

実行コマンド：

- `node --test --test-concurrency=1 test/invoice-images.test.js test/issuer-image.test.js`（新規画像操作と既存画像加工の最終個別再確認）
- `node --test --test-concurrency=1 --test-name-pattern 'Electron seal mm|QA seal initial|Chrome header|Electron header' test/seal-width.test.js cloud-auth-qa/seal-height-headless.cjs cloud-auth-qa/header-layout-headless.cjs`（Chromeは既存INVOICE_QA_CHROMEを使用）
- `node --test --test-concurrency=1 test/issuer-image.test.js test/storage-image-ipc.test.js`
- `node --test --test-name-pattern '顧客|別領域の発行者や口座|画像の読み込み中|画像IPCは所属|旧SQLiteの埋め込み|印影のmm項目' test/storage-areas.test.js`
- 常設専用環境を `Invoke-InvoiceQA.ps1 -Action Functions` で起動、専用DB初期化・qa-masters.sql適用、`Invoke-InvoiceQaTests $qa -Tests @('qa-image-browser.cjs','qa-invoice-masters-browser.cjs','qa-meta-edit-browser.cjs')`。ログ `runs/qa-20261221-214539-26d508ff/logs/`。最終共通FileReader・画像状況表示の調整後 `qa-image-browser.cjs` 単独再確認合格、ログ `runs/qa-20261221-214824-d88c15b1/logs/`。両検証環境とも終了時停止。重複再実行を件数に加算していない。

未確認は利用者の実データ・実ウィンドウの目視、実サーバーでの動作、実機印刷、全92件回帰、既知SEAL-02。画像ファイルの自動削除・容量変更・帳票CSS変更なし。


## 第7-5工程：サブPC統合回帰（2026-12-22）

利用者承認により現行HEAD `e5a78ad87ba24349e4afbac1a3a8a51178b44a2f` を検証。開始時・統合実行終了時は作業ツリー差分なし、ローカルのorigin/mainと一致。台帳92件のうちNode/Electron/Chromeの66件（親1件・子6件を含む）を2026-12-22 10:44:03〜10:47:33 JSTに直列実行した。統合実行結果は64合格・1不合格・1タイムアウト中断・0スキップ、別途PHP/MySQLの26件未実施。終了コード1。

| テストID | 結果 | 件数 |
| --- | --- | ---: |
| KEY-01〜02、LIC-01〜02 | 合格 | 4 |
| AREA-01〜29、AREA-22-01〜06 | 合格 | 35 |
| REST-01〜14、DONE-01〜05 | 合格 | 19 |
| IMG-01、IMG-02、IMG-INVOICE-01 | 合格 | 3 |
| SEAL-01、WEB-01、HEADER-01 | 合格 | 3 |
| SEAL-02 | 既知の不合格 | 1 |
| HEADER-02 | 統合実行で90秒タイムアウト中断、診断単独実行で合格 | 1 |
| QA-01〜04、QA-IMG-01〜07、QA-MASTER-01〜08 | 未実施（PHP/MySQL） | 19 |
| QA-IMG-WEB-01、QA-MASTER-WEB-01、QA-ISSUER-WEB-01、QA-ISSUER-IMG-WEB-01、QA-CUSTOMER-WEB-01、QA-INVOICE-MASTER-WEB-01、QA-META-EDIT-WEB-01 | 未実施（Chrome/PHP/MySQL） | 7 |

- WindowsサブPC、Node v26.14.0、npm 11.21.3、Electron 45.6.1、Chrome 159.0.8154.112、PowerShell 7.6.11 / Windows PowerShell 5.1。Chromeの実行パスは `C:/Program Files (x86)/Google/Chrome/Application/chrome.exe`。合成データ、専用一時プロファイル・DB・ローカルHTTPフィクスチャを使用し、外部通信を抑止。未導入の @fontsource-variable/noto-sans-jp、@fontsource/ibm-plex-mono、@fontsource/ibm-plex-sans、electron-builder、lucide は配布ビルド用途で今回の実行に不要。テストでは外部CDNを遮断し代替フォント等で検証。追加インストールなし。
- 実行コマンドは `node --test --test-concurrency=1 --test-reporter=spec test/*.test.js cloud-auth-qa/seal-height-headless.cjs cloud-auth-qa/header-layout-headless.cjs` 相当（実際には9本のtest/*.test.jsを明示指定）。`INVOICE_QA_CHROME` と `INVOICE_LAYOUT_ARTIFACT_DIR` を指定。正確なコマンドはrun-metadata.json。
- SEAL-02は第7-1工程と同じ、A4/B5×ロゴあり80明細・短い発行者×30mm正方形・縦長15×30mmのプレビュー/印刷で印影と明細表が重なる8指摘。利用者調整の位置指定と絶対配置が関係する既知課題として保留。
- HEADER-02は90秒のタイムアウトで中断。新規不具合と確定できないため、隔離したテストのコピーに診断出力だけを追加し、同じソース・判定条件・制限時間で単独実行を1回実施。1件合格（約1.72秒）で再現せず、停止箇所・原因は不明。統合実行の64合格という結果は維持し、診断合格を重複計上しない。再発時はElectron子プロセスの起動・非同期IPC/画面待機・終了の時系列を取得し、原因を確認してから修正案を判断する。
- ログ・成果物（サブPCのみ）：`C:/Users/Owner/AppData/Local/InvoiceQA/integration-7-5-subpc-20261222-104403/`。node-regression.log、run-metadata.json、header-02-diagnostic.log、artifacts/（PDF18件・座標JSON1件）。PDFの生成・自動判定を実施、全PDFの目視は未実施。メインPCの過去記録は今回の合格件数に加算していない。
- 残り26件はメインPCの常設専用ローカル環境で、本書第1工程の `Invoke-InvoiceQA.ps1 -Action Functions` → `Start-InvoiceQa` → `Initialize-InvoiceQa $qa` → 専用DBへのqa-masters.sql適用の手順を使用。以下の10スクリプトを実行し、finallyで `Stop-InvoiceQa $qa` を実行する。

```powershell
Invoke-InvoiceQaTests $qa -Tests @(
    'qa-flows.cjs', 'qa-images-flows.cjs', 'qa-masters-flows.cjs',
    'qa-image-browser.cjs', 'qa-masters-browser.cjs', 'qa-issuer-browser.cjs',
    'qa-issuer-images-browser.cjs', 'qa-customer-browser.cjs',
    'qa-invoice-masters-browser.cjs', 'qa-meta-edit-browser.cjs'
)
```

今回のプログラム・CSS・判定条件の変更、PHP/MySQL環境構築、実サーバー接続、FTP、配布、Gitコミット・同期はなし。残り26件、HEADER-02の原因特定、既知SEAL-02、実機印刷・実データ・実環境の確認は別途承認待ち。

## 第7-5工程：メインPC引き継ぎと累積統合回帰結果（2026-12-23記録）

対象e5a78ad87ba24349e4afbac1a3a8a51178b44a2f。上記サブPC記録とメインPCのRESULT.mdを統合。同期済み27fce35との差は管理資料2件のみ。再実行・台帳増減なし。台帳92件（親1件・子6件を含む、末端91件）。

| 実行区分 | 件数 | 合格 | 既知不合格 | 中断 |
| --- | ---: | ---: | ---: | ---: |
| サブPC統合実行（引き継ぎ） | 66 | 64 | 1（SEAL-02） | 1（HEADER-02） |
| メインPC：HEADER-02個別再確認 | 1 | 1 | 0 | 0 |
| メインPC：QA-01〜04 | 4 | 4 | 0 | 0 |
| メインPC：QA-IMG-01〜07 | 7 | 7 | 0 | 0 |
| メインPC：QA-MASTER-01〜08 | 8 | 8 | 0 | 0 |
| メインPC：QA-IMG-WEB-01、QA-MASTER-WEB-01、QA-ISSUER-WEB-01、QA-ISSUER-IMG-WEB-01、QA-CUSTOMER-WEB-01、QA-INVOICE-MASTER-WEB-01、QA-META-EDIT-WEB-01 | 7 | 7 | 0 | 0 |
| 累積最終判定（HEADER-02は1件として集計） | 92 | 91 | 1 | 0 |

新規不合格・未実施・スキップはいずれも0。サブPCの診断単独合格は重複計上しない。HEADER-02はメインPCで約14.9秒で合格、90秒タイムアウト原因は未特定。SEAL-02の既知8条件と印影幅初期空白は保留。

メインPC環境: Windows 11 Home 10.0.26300、Node 26.14.0、Electron 45.6.1、Chrome 159.0.8154.108、PHP 8.4.29、MySQL 8.4.13。既存常設環境・合成データ・専用一時DBを使用、検証用PHP/MySQL停止済み。HEADER-02は `node --test --test-name-pattern 'Electron header' cloud-auth-qa/header-layout-headless.cjs`。PHP/MySQL関連は既存Invoke-InvoiceQA.ps1のFunctionsモードで専用DB初期化・qa-masters.sql適用後、上のサブPC節の10スクリプトを実行した。

根拠: C:/Users/takas/AppData/Local/InvoiceQA/integration-7-5-main-20261222-205226/RESULT.md（個別ログ、qa-tests、exit-codes.txt、qa-log-location.txt）。実環境の利用者報告とChatGPTのHTTP比較70件一致はPROGRESS.mdに記録し、自動テスト合格数へ含めない。PHP4件ソース照合と実機印刷は未確認。今後の共通化に必要な検証はROADMAP.mdの詳細設計参照。

## 基本操作共通化 第2工程（2026-12-23）

基準dddcb5a。既存台帳92件（親1件・子6件を含む、末端91件）に増減なし。以下の関連14件の最終個別結果は全件合格。全体回帰は第7工程で実施する。

| ID | 件数 | 今回の確認内容 |
| --- | ---: | --- |
| HEADER-01/02 | 2 | 実Chrome/Electronの共通ヘッダー、A4印刷を含む名称/順序、利用権限、共通一覧、開閉・フォーカス（Web）、新規・保存・読込（Electron）、保存中の操作抑止・編集後の未保存・失敗時の成功案内解除、1440/560/360px。認証・保存・HTTP/IPCは既存の模擬応答 |
| WEB-01 | 1 | 共通一覧への変更に合わせた既存画像参照・保存/上書き・再読込・画像取得/保存失敗時の編集保持と印刷保護（実Chrome・模擬API） |
| IMG-INVOICE-01、IMG-02 | 2 | 実Electron・IPC/SQLiteの画像登録/請求書保存/再読込・履歴・容量・バックアップ回帰 |
| AREA-08/09 | 2 | ローカルの別領域請求書・発行者・口座・削除・新規登録の所属・スナップショット（模擬レンダラー） |
| QA-IMG-WEB-01、QA-MASTER-WEB-01、QA-ISSUER-WEB-01、QA-ISSUER-IMG-WEB-01、QA-CUSTOMER-WEB-01、QA-INVOICE-MASTER-WEB-01、QA-META-EDIT-WEB-01 | 7 | 実Chrome/PHP/MySQL。共通操作入口へ変更、既存画像・マスター・本人境界・編集保護の回帰。QA-INVOICE-MASTER-WEB-01で本人の合成請求書51件を作成し50件＋1件のページ取得・取得済み件数・重複なし・未取得日時・削除なしを確認。保存失敗に対する状態表示の検査を追加 |

実行: `node --test --test-concurrency=1 cloud-auth-qa/header-layout-headless.cjs cloud-auth-qa/seal-height-headless.cjs test/invoice-images.test.js test/storage-image-ipc.test.js`、HEADER-01/02は表記期待値とフォーカス条件修正後に同ヘッダーファイル単独で最終2件合格。AREAは `node --test --test-name-pattern '別領域の請求書ID|別領域の発行者や口座' test/storage-areas.test.js`。Chrome実行ファイルをINVOICE_QA_CHROMEで指定。

実PHP/MySQLは既存Invoke-InvoiceQA.ps1 Functionsモード、専用一時DB初期化・qa-masters.sql適用後、上記7 browserスクリプトを実行。ログ: ローカル検証環境/runs/qa-20261223-110937-73c7f399/logs/。停止処理完了。最終の共通一覧フォーカス/Esc調整はHEADER-01/02で確認した（PHP検証環境のコピー作成後の変更）。実サーバー、実ウィンドウの手動目視、既知SEAL-02・印影幅初期空白、実機印刷、全体回帰は未実施。

## 基本操作共通化 第3工程（2026-12-23）

基準a71508b。台帳92件（親1件・子6件を含む、末端91件）の増減なし。既存テストの検証範囲を拡張し、移行SQLは別の隔離DB検証として記録する。

| ID | 件数 | 今回の確認範囲 |
| --- | ---: | --- |
| QA-01〜04 | 4 | セッション、本人限定削除・他者/未認証/CSRF・不正ID・不存在の拒否、新規/上書き日時、入力不正失敗で日時不変、発行日と全件数。QA-02は専用のINVOICE_QA_MIGRATION_FIXTURE=1で同じ作成日時・未記録更新日時の旧51件を50+1件で取得して数値ID順、重複なし、旧参照JSON取得、削除後件数を確認 |
| QA-IMG-01〜07 | 7 | 実PHP/DB、画像登録・参照・所属・失敗時の既存画像と請求書保全 |
| QA-INVOICE-MASTER-WEB-01 | 1 | 実Chrome/PHP/MySQL、共通一覧の全件数、発行日/更新日時、51件取得、削除キャンセル・HTTP失敗模擬・本人削除・編集中IDの解除と履歴保持。更新日時順・画像参照付き削除も対象 |
| QA-META-EDIT-WEB-01、QA-IMG-WEB-01 | 2 | 実Chrome/PHP/MySQL、編集保護と画像参照保存/読込の回帰 |
| HEADER-01/02、WEB-01、IMG-INVOICE-01 | 4 | 実Chrome/Electron、共通UIと簡易版制限、保存状態、Electronの既存保存・削除（HEADER-02はIPC模擬）、画像実IPC、帳票/印刷保護回帰 |

隔離SQL検証: 既存常設環境のStart-InvoiceQa/Initialize-InvoiceQaで専用DBを構築し、qa-masters.sqlを適用。空の請求書テーブルを基準コミットの旧qa-invoices.sqlへ置き換え、合成アカウント1件、画像資産2件/画像組1件、発行者・取引先各1件、同一created_atの旧請求書51件（画像参照JSON）を投入。移行SQLを2回適用し、請求書JSONのSHA-256・ID/所属/作成日時、画像ID・ハッシュ・参照、マスターJSONと外部キー一覧が一致、全旧行のupdated_atがNULLであることを確認した。初回API検証は文字列id別名による辞書順並べ替えの不具合を検出、SQLを数値主キーの修飾名へ修正し、同一日時ページ分割を再検証して合格。別の専用新規DBでも同じ旧データ条件で再確認、請求書削除後に旧請求書50、画像資産2・画像組1・発行者1・取引先1を確認。ログ: ローカル検証環境/runs/qa-20261223-130006-27421993/logs/migration-check.txt、同qa-20261223-130223-be9a5fd2/logs/delete-check.txt。実行はMySQL 8.4.13/PHP 8.4.29、MariaDB 10.11.18実機適用は未確認。

関連実行コマンド: `node --test --test-concurrency=1 cloud-auth-qa/header-layout-headless.cjs cloud-auth-qa/seal-height-headless.cjs test/invoice-images.test.js`、必要な個別再実行。PHP/MySQLは専用Invoke-InvoiceQA.ps1 Functionsモード、上記の合成データを使用し `Invoke-InvoiceQaTests $qa -Tests @('qa-flows.cjs','qa-images-flows.cjs','qa-invoice-masters-browser.cjs','qa-meta-edit-browser.cjs','qa-image-browser.cjs')`。初回のWEB-01は一覧再取得時の古い要素と簡易版のロード完了待ち不足を修正後合格。QA-INVOICE-MASTER-WEB-01は削除ボタン追加に対応した取得ボタン限定セレクターで再確認。

最終個別合計18件合格、不合格・スキップ0（再実行を重複計上しない）。QA-INVOICE-MASTER-WEB-01は更新日時順・画像参照付き削除/画像保持を追加後の最終実行でも合格（ログ: ローカル検証環境/runs/qa-20261223-130400-cc469228/logs/qa-invoice-masters-browser.cjs.log）。HEADER-02は既存Electronの一覧から削除し保存用IPCの記録件数が減ることを追加確認し、個別合格。QA-IMG-01〜07・QA-META-EDIT-WEB-01・QA-IMG-WEB-01・IMG-INVOICE-01は初回実行で合格し、後の数値ソート・一覧再取得調整は最終QA-02/QA-INVOICE-MASTER-WEB-01/WEB-01で確認。全体回帰・MariaDB実環境・別端末の同時変更・実機印刷は未確認。検証用PHP/MySQL停止済み。

## 基本操作共通化 第4工程：リセット・未保存編集保護（2026-12-26）

基準5f6e5f9、専用一時プロファイル・合成データで関連5件を選択。既存3件の検査を拡張し、台帳の件数は92件（末端91件）のまま。最終個別結果は合格5件、不合格・スキップ0件。再実行は重複計上しない。

| ID | 実行環境・方法 | 確認結果 |
| --- | --- | --- |
| HEADER-01 | 実Chromeヘッドレス、既存HTTP模擬環境 | Web簡易版はリセット確認時に保存非表示、取消で確定済み入力を維持、破棄で初期サンプルへ。保存・一覧の制限を維持。合格 |
| HEADER-02 | 実Electronレンダラー、認証・保存のIPC応答は模擬 | 未変更の初期化、キャンセル、破棄、保存失敗時の編集保持、再試行成功後の保存先記録とID解除、既存一覧の保存/削除。合格 |
| QA-MASTER-WEB-01 | 実Chrome・ローカルPHP/MySQL。HTTP 503、fetch例外、応答保留をテスト側で注入 | 実ボタン2回、初期状態比較、取消/破棄、新規・上書き後の保存レコード照合、失敗後の再試行、多重操作防止、遅延中の追加入力保持、新規・読込・編集中削除の取消とID保持、ログアウト保護。保存中に専用セッションを失効させ、別人への遅延応答拒否と本人再ログイン時の下書き復元。合格 |
| QA-INVOICE-MASTER-WEB-01 | 実Chrome・ローカルPHP/MySQL | 新規・再読込・削除・失敗時保持、スナップショット保護の回帰。合格 |
| QA-META-EDIT-WEB-01 | 実Chrome・ローカルPHP/MySQL | モーダルの未適用編集・遷移抑止、プレビュー設定、セッション別保護の回帰。合格 |

実行は `node --test --test-concurrency=1 cloud-auth-qa/header-layout-headless.cjs`。実PHP/MySQLは既存のローカル検証環境で `Invoke-InvoiceQA.ps1 -Action Functions`、Start-InvoiceQa → Initialize-InvoiceQa → 専用一時DBへqa-masters.sql → `Invoke-InvoiceQaTests $qa -Tests @('qa-masters-browser.cjs','qa-invoice-masters-browser.cjs','qa-meta-edit-browser.cjs')`、finallyでStop-InvoiceQa。ChromeはINVOICE_QA_CHROMEで指定。検証ログはローカル検証環境/runs/qa-20261226-112234-b5b9a781/logs/。QA-MASTER-WEB-01に切替取消と通信待ち追加入力、通信切断模擬を順次追加し個別合格（同qa-20261226-112602-f219f275、qa-20261226-112734-92982e81のlogs/）。検証用プロセス停止済み。

端末の実データ、実サーバー、マウスによる手動目視、実ネットワーク遮断、実ストレージ障害、全体回帰は未実施。第7工程の全体回帰は別承認。

## 基本操作共通化 第5工程：発行者の直接登録（2026-12-26）

台帳92件（末端91件、親1件・子6件を含む）を維持。既存4ファイルの検証を拡張。関連7件の最終個別結果は合格7、不合格・スキップ0。初回のHEADER-02は初期請求書と試験用発行者が同名で取消前後の比較に失敗し、合成名称を一意にして再確認した。再実行は重複計上しない。

| ID | 環境・確認範囲 | 結果 |
|---|---|---|
| HEADER-01 | Chrome・合成HTTP。簡易版で登録非表示・処理拒否、既存手入力 | 合格 |
| HEADER-02 | Electron・認証と保存IPC模擬。未認証制限、空名、画像なし、保存失敗時の入力・任意項目保持と追加分の取消、再試行、設定取消後のマスター保持 | 合格 |
| IMG-INVOICE-01 | Electron・実画像IPCと専用SQLite。参照IDと幅、同名候補取消・一致利用、別領域の合成候補除外、旧画像除外、手入力振込先、適用、既存マスター・過去請求書保全、再起動後復元。ファイル選択・確認応答は模擬 | 合格 |
| QA-META-EDIT-WEB-01 | Chrome・隔離PHP/MySQL。ボタン表示位置と連打、旧画像除外取消、候補取得通信失敗、DB登録成功後の応答喪失と再照合、登録番号候補から別件追加、既存保全、遅延応答、認証切れ、別人分離、本人復元・再試行。通信障害・遅延はfetchで模擬 | 合格 |
| QA-INVOICE-MASTER-WEB-01 | Chrome・隔離PHP/MySQL。登録確認取消、新規ID・口座ID解除・振込先文字保持、ロゴと再切り抜き後の印影の画像組ID、旧請求書保全、再読み込み・別人分離 | 合格 |
| QA-ISSUER-WEB-01、QA-ISSUER-IMG-WEB-01 | Chrome・隔離PHP/MySQL。既存マスター管理、一括保存・口座・競合・画像操作・セッション境界の回帰 | 各合格 |

実行：node --test --test-concurrency=1 cloud-auth-qa/header-layout-headless.cjs test/invoice-images.test.js。既存Invoke-InvoiceQA.ps1のFunctionsモード、Start-InvoiceQa、Initialize-InvoiceQa、一時DBにqa-masters.sqlを適用し、Invoke-InvoiceQaTests $qa -Tests @('qa-meta-edit-browser.cjs','qa-invoice-masters-browser.cjs','qa-issuer-browser.cjs','qa-issuer-images-browser.cjs')、finallyでStop-InvoiceQa。専用プロファイル・合成データを使用。最終ログはローカル検証環境/runs/qa-20261226-143833-779c2358/logs/。起動した検証プロセス停止済み。

未実施：全件回帰、実サーバー、実データ、利用者による手動目視、複数端末同時作成、実ディスク故障、すべての旧画像の組合せ。既知の印影問題は対象外。

## 基本操作共通化 第6工程：振込先の直接登録（2026-12-26）

既存6ファイルの検証を拡張。台帳92件（親1件を含み末端91件）で増減なし。関連28件（末端27件＋親1件）の最終個別結果は合格28件、不合格0件、スキップ0件。個別再実行を重複計上しない。

| テストID | 件数 | 検証内容・結果 |
|---|---:|---|
| HEADER-01/02 | 2 | Chrome簡易版／未認証Electronで利用制限。認証済みElectronで発行者登録直後の6欄、360px縦・1440px横、金融機関名への種類混入と空白拒否、保存失敗時復元・再試行・取消後の登録保持・所属切替。保存失敗とライセンスIPCは模擬。合格 |
| IMG-INVOICE-01、IMG-01 | 2 | 実Electron・一時SQLite・画像IPC。新規・連打・重複抑止、金融機関名と種類の分離、連結表示、先頭ゼロ、振込先・名義保持とID適用、過去請求書、再起動復元。既存画像処理の回帰も合格 |
| QA-MASTER-01〜08 | 8 | 実PHP/MySQLで管理API回帰。03に種類の追加・読み込み・旧口座で未指定の保持・更新時省略・順序・不正候補/制御文字/超長/型エラー422・失敗後データ同一を拡張。別人所属拒否・競合・一括失敗と履歴の保全。合格 |
| QA-INVOICE-MASTER-WEB-01 | 1 | 実Chrome/PHP/MySQL。別端末相当の更新後に実409、再確認前の再送なし、既存配列全体と画像保全、新規・完全一致・部分一致取消・多重操作、保存済み応答の消失をfetchで模擬し、再照合時のPOST増加なし、手入力・過去請求書の保持。合格 |
| QA-META-EDIT-WEB-01 | 1 | 確認後の認証切れ、別アカウントへの入力・関連IDの非開示、本人だけの復元と再試行、編集取消後の口座保持、確認後に別クライアントで発行者削除、誤登録拒否と入力保持。合格 |
| QA-ISSUER-WEB-01、QA-ISSUER-IMG-WEB-01 | 2 | 既存管理画面で新旧口座混在、名称表示、種類を維持した再保存、従来の削除・競合・画像管理。合格 |
| AREA-05〜07、AREA-09、AREA-20、AREA-22（親1・子6） | 12 | 既存の専用データによる領域所属、形式1/2保存・旧データ復元・再起動・バックアップ・別領域ID拒否と履歴保持。合格 |

- ローカル：node --test --test-concurrency=1 cloud-auth-qa/header-layout-headless.cjs test/invoice-images.test.js test/issuer-image.test.js。node --test --test-name-pattern='別領域の発行者や口座|複数領域|形式2のSQLite保存|形式1・2は起動時' test/storage-areas.test.js。
- Web：既存のInvoke-InvoiceQA.ps1（Functions）で隔離PHP/MySQL・一時DBを初期化しqa-masters.sqlを適用。Invoke-InvoiceQaTests $qa -Tests @('qa-masters-flows.cjs','qa-invoice-masters-browser.cjs','qa-meta-edit-browser.cjs','qa-issuer-browser.cjs','qa-issuer-images-browser.cjs')。合成アカウント・専用Chromeを使用し、finallyでStop-InvoiceQa。最終ログはローカル検証環境/runs/qa-20261226-181718-479927f3/logs/。
- 初回の検査ではHEADER-02が360pxでPC配置を期待し、IMG-INVOICE-01は手入力欄を操作せずコピーだけを変更して適用で不一致。画面幅別の実測、実入力を含む検査に修正。QA-ISSUER-WEB-01は互換性検査後の合成更新番号を取得するよう修正、QA-META-EDIT-WEB-01は削除前に実際の発行者選択イベントを通すよう修正後、いずれも合格。判定の無効化なし。
- 実サーバー、利用者データ、実スマートフォン、物理的な通信・ディスク障害、複数実端末の同時操作、全件回帰は未実施。通信異常はfetch、別端末操作は別の実API要求で再現。第7工程には進まない。
