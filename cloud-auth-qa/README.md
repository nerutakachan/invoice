# クラウド版のアカウント検証

## 現行のWeb配布準備（2026-12-20）

利用者承認済みの配布方式は [配布対象一覧](../scripts/web-deploy-manifest.json) による実行用ファイル一式の反映です。以下に残る個別差し替え・反映手順は当時の検証記録として参照してください。

2026-12-21の第7-2工程で、開発用b87f2d3からテストサーバー情報へ承認済み14更新・2追加を反映しました。当時のローカル配布確認は73件全SHA-256一致、更新/追加/競合0、保全1（.htaccess）です。配布状態記録も73件一致。実サーバーへの転送と最新DBへのSQL適用は未実施です。

| 開発用配布元 | テストサーバー情報の配置先 |
| --- | --- |
| 共通HTML・CSS・JS 69件 | `public_html/invoice-cloud-auth-qa/app/`（相対階層維持） |
| `cloud-auth-qa/public/index.php`、`invoices.php`、`images.php`、`masters.php`、`style.css` | `public_html/invoice-cloud-auth-qa/`（共通69件と計74件） |
| 公開用共通69件、認証PHP・CSS2件（計71件・予定） | `public_html/invoice/` と `invoice/auth/`。公開用DB、非公開設定、既定ファイル・アクセス制限、旧PHP退避を確定するまでは反映対象外 |

PowerShell 7で開発用invoiceをVS Codeで開き、「ターミナル」→「タスクの実行」→「Web版: 配布確認（読み取り専用）」を実行します。追加・更新・一致・余剰・競合と承認用計画ハッシュが表示されます。内容を確認し承認後、「Web版: 配布準備（承認後のローカル反映）」に計画ハッシュと個別に承認した競合の相対パス（カンマ区切り、競合なしなら空欄）を入力します。初回は一致しない既存ファイルをすべて競合扱いとします。確認後に内容が変わった場合は再確認が必要です。競合は配置先と配布元の内容を比較し、必要な利用者調整を開発用に取り込んでから承認してください。

コマンドで行う場合は開発用フォルダーから `pwsh -NoProfile -File scripts/Prepare-WebDeployment.ps1 -Mode Check` を実行します。個別のSHA-256は `-Verbose`、一時フォルダーでの検証は `-DestinationRoot <public_htmlを含む一時フォルダー>` を指定します。反映時は `-Mode Apply -ApprovedPlan <計画ハッシュ>`、競合があれば `-ApprovedConflictPaths <承認済み相対パスのカンマ区切り>` を指定します。

反映成功後、テストサーバー情報直下（public_html外）の `.web-deployment-state.json` に正式配布対象のSHA-256（現行74件）を記録し、次回の独自変更検出に使用します。このローカル管理記録は実サーバーへのアップロード対象外です。配布前後の照合、既存ファイルの一時退避と失敗時の復元を行います。復元できない場合はバックアップのパスを表示します。余剰ファイル・設定・既存DB・画像は保持します。静的参照検査はHTML属性、CSSのimport/url、PHPのリテラルのrequire/include、JSの相対モジュール参照と既知のQA認証接続先を対象とします。外部URL・動的に構築される任意の参照の実行時確認は別工程です。

実サーバーの転送は利用者自身がVS Codeから行います。AIによる実サーバー操作は禁止し、読み取り調査も別途承認が必要です。FTP・BASIC認証・DB・画像保存先の設定は配布対象外です。今回の方式実装時点ではテストサーバー情報への反映を実施していません。

その後2026-12-20、利用者が個別承認した更新13件・追加4件をローカルのテストサーバー情報へ反映しました。検証用の正規配置71件と状態記録のSHA-256が一致し、再確認は一致71・更新0・追加0・競合0です。利用者調整・重複JS43件・.htaccess・固有設定・Web簡易版を保全しました。重複JSの整理と実サーバーへのアップロードは別途承認待ちです。詳細は [PROGRESS.md](../PROGRESS.md) を参照してください。

同日、利用者承認後に検証用直下の重複 `js/` 43件を、公開領域外の `web-deployment-backup/invoice-cloud-auth-qa-js-20261220-130331/` へフォルダーごと退避しました。正規の `app/js/` は維持し、退避前後のSHA-256全件一致、配布確認の一致71・更新0・追加0・競合0・余剰/保全1（.htaccess）を確認済みです。退避先と状態記録はローカル管理用で、アップロード対象外です。復元する場合は [PROGRESS.md](../PROGRESS.md) の照合・復元手順を使用し、別途承認後に元の場所へ戻します。実サーバーのアップロード・削除は今回実施していません。

その後、2026-12-20に利用者から実サーバーへのアップロードと基本動作確認の完了報告（問題なさそう）がありました。個々の手動確認結果と現在の実サーバーSHA-256は未報告・未確認です。利用者による配置先のdocument.cssとcloud-invoices.jsの微調整を保全しており、現在のローカルCheckは一致69・更新/競合2・追加0・余剰1。旧開発用で上書きせず、取り込み承認後に再照合します。クラウド管理機能を優先し、画像容量の詳細な性能測定・最終確定は保留、現行の上限を維持します。変更点・事前調査は [PROGRESS.md](../PROGRESS.md) を参照してください。

同日、利用者承認後に上記2件を開発用へ取り込み、現在の配布確認は一致71・更新0・追加0・競合0・余剰1です。状態記録の2件の旧ハッシュは今回維持し、配布先は変更していません。関連検証でロゴあり・最大印影の一部Electron帳票に重なりが見つかったため、指定位置を維持してPROGRESS.mdとTESTING.mdに記録しました。形式2のクラウド管理機能の詳細設計案は [ROADMAP.md](../ROADMAP.md) 参照。実装は別途承認待ちです。

その後、クラウド管理第1工程のローカル実装を承認され、配布一覧に `masters.php` を追加しました。現在の配布確認は72件中70一致、index.php更新1、masters.php追加1、競合0、余剰1です。SQL・テスト・設定は公開対象外で、実際の配置先と状態記録は変更していません。UIへの接続は後続工程です。

## 第7-3工程の準備（利用者によるphpMyAdmin操作・承認待ち）

第7-1工程で全90件を実行し、89件合格、既知の印影重なり1件不合格、スキップ0でした。管理機能の検証25件は合格。ローカルMySQLで管理SQLを3回適用し、既存データと構造を保持することを確認しました。実環境MariaDBの適用は以下の手順で別途確認します。

1. phpMyAdminで検証用の専用DBを選択します。バックアップ取得からSQL適用結果の比較終了まで検証用Webでのデータ更新を控えます。
2. 「エクスポート」→「詳細（カスタム）」で選択DBの全テーブル、SQL形式、構造とデータを選び、現在のDBのSQLファイルをGit管理外のローカルフォルダーへ保存します。2026-12-20の画像管理テーブル追加前のバックアップはそのまま保管し、今回の新しいバックアップとは別ファイルにします。保存ファイルが空でないこと、現在のテーブルの構造とデータが含まれること、取得日時・対象・SHA-256を記録します。画像ファイルと非公開設定の既存バックアップも保全し、最新の復旧に必要なバックアップを確認してください。
3. 「SQL」で以下の読み取り照会を実行し、選択DB、既存テーブル、件数を確認します。既存4テーブルの構造をphpMyAdminの「構造」で確認し、アカウントID・画像IDの型と文字照合順序、主キー・一意索引、InnoDB・外部キーを照合します。内容の保全確認のため既存4テーブルのデータのみのエクスポートも保持します。認証情報や個人情報を報告資料に転記しないでください。

```sql
SELECT DATABASE();
SHOW TABLES;
SELECT 'accounts' AS item, COUNT(*) AS records FROM invoice_qa_registered_accounts
UNION ALL SELECT 'invoices', COUNT(*) FROM invoice_qa_invoices
UNION ALL SELECT 'image_assets', COUNT(*) FROM invoice_qa_image_assets
UNION ALL SELECT 'image_versions', COUNT(*) FROM invoice_qa_image_versions;
```

4. 既存4テーブルが揃い、追加対象4テーブルが存在しないこと、最新バックアップが取得できていることを確認します。既に追加対象が存在する場合は構造を確認し、差異の解決前に適用を進めないでください。選択済みDBの「インポート」で開発用invoiceの [qa-masters.sql](qa-masters.sql) を指定し、SQL形式で実行します。SQLファイルにDBの選択命令はないため、選択先を必ず確認します。既存のアカウント・請求書・画像テーブルの初期化SQLは実行しません。
5. 正常終了後、既存4テーブルの件数を手順3と再照合し、データのみのエクスポートを比較します。以下で追加4テーブル・索引・外部キーを確認します。今回新規作成した4テーブルの件数は0件、既存テーブルの件数とデータは適用前と一致することを期待します。

```sql
SHOW TABLES;
SELECT 'issuers' AS item, COUNT(*) AS records FROM invoice_qa_issuers
UNION ALL SELECT 'bank_accounts', COUNT(*) FROM invoice_qa_issuer_bank_accounts
UNION ALL SELECT 'customers', COUNT(*) FROM invoice_qa_customers
UNION ALL SELECT 'business_settings', COUNT(*) FROM invoice_qa_business_settings;

SELECT INDEX_NAME, SEQ_IN_INDEX, COLUMN_NAME, NON_UNIQUE
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'invoice_qa_image_versions' AND NON_UNIQUE = 0
ORDER BY INDEX_NAME, SEQ_IN_INDEX;

SELECT TABLE_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME
FROM information_schema.REFERENTIAL_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('invoice_qa_issuers', 'invoice_qa_issuer_bank_accounts',
    'invoice_qa_customers', 'invoice_qa_business_settings');
```

画像組は一意索引の列順がaccount_id、idであることを確認します。同等索引が既にあれば追加SQLは新設を省略します。新規4テーブルの外部キーは6制約（発行者のアカウント、ロゴ、印影、口座の発行者、顧客のアカウント、業務設定のアカウント）です。既存4制約も維持します。構造と外部キーの詳細はqa-masters.sqlを参照してください。

SQLエラー時は操作を止め、エラー内容と現時点のテーブル・索引の状況を確認します。DDLは途中まで確定する可能性があるため、単純なロールバックを前提にしません。既存のテーブルやレコードを削除せず、最新バックアップを保全したうえで適用できた範囲と復旧案を個別確認してください。既存テーブルの構造が想定と一致しない場合は再適用前に相談します。

アップロードは別途承認後に利用者自身がVS Codeで行います。DB適用結果の確認、現行74ファイルの配布Check、BASIC認証、画像保存先と非公開設定の維持、対象パス、FTP自動アップロード無効、公開用Web簡易版が対象外であることを確認してから、承認済みファイルを配置します。PHP、JavaScript・CSS、最後にapp/index.htmlの順で扱い、同期後に実環境の確認へ進みます。SQL・テスト・非公開設定・配布状態記録を公開用としてアップロードしません。

## クラウド管理通信・利用条件（第2工程）

QAログイン時に発行者・取引先の全ページと業務設定を取得します。管理データの状態はアカウントメニューに表示し、失敗時は再取得できます。新規アカウントの空一覧も取得成功として扱います。第2工程完了時点では管理画面の操作制限を維持していました。第3工程の利用範囲は次節を参照してください。API認証応答の `accountId` は本人確認済みセッションのIDです。アカウントの変更や認証切れ時に管理キャッシュ・請求書一覧・画像キャッシュを初期化し、旧セッションの応答を無効にします。未保存確認で保存に失敗した場合はログアウトを止めます。認証切れで保留した請求書は同一ページ内で本人が再ログインした際に復元できます。保存結果不明の場合は本人の保存一覧を確認してください。ページを閉じると保留メモリは失われます。

正式配布対象は共通69件、QA74件、公開予定の簡易版71件。テストファイル、SQL、設定は公開対象外です。ローカル配置・実環境反映は別途承認が必要です。

## 事業・個人管理、発行者・口座（第3工程）

開発用では、検証用クラウド版にログインし管理データの読み込みが成功すると、設定の「事業・個人管理」が利用できます。既存画面の「事業・個人を追加」「振込先を追加」、一覧選択と削除を使用し、編集後に「変更を保存」を押すと発行者と所属口座を一括保存します。失敗や更新競合では入力を維持します。最新情報を取得し直す場合は「変更を破棄」を使用します。未保存の変更がある場合は保存または破棄を選択するまで画面閉鎖・ログアウトを保留します。認証切れで保留した編集はページを閉じず本人が再ログインした場合に復元できます。

第3工程では登録済みの画像参照・表示幅を維持しました。画像操作は第4工程の説明を参照してください。取引先の画面は第5工程、請求書へのマスター適用は第6工程の説明を参照してください。第3工程時点の実行ファイル一覧は共通68件、QA73件、公開予定70件でした。現行は共通69件、QA74件、公開予定71件です。開発用の実装であり、ローカル配置と実サーバーへの反映は別途承認が必要です。

## 発行者マスターと画像APIの連携（第4工程）

事業・個人管理で発行者を選択し、既存の「画像を登録」「画像を差し替え」「切り抜き直す」「画像を削除」「表示幅を確定」を使います。画像登録成功後は編集データにversionIdと印影寸法を保持し、発行者・口座の「変更を保存」で既存管理APIと一括確定します。PNG/JPEG/WebPの原画像を既存画像APIへ登録し、PNGの加工済み画像を登録します。原画像・加工済み画像は本人のSHA-256によって重複排除され、既存の画像組IDを使用します。画像URLやバイナリをマスターJSONへ格納しません。表示用PNGは本人のセッション内のキャッシュで復元します。画像取得に失敗した場合は「画像を再取得」を使用できます。

印影寸法・加工・容量の既存仕様を維持します。幅は5〜30mm、高さ30mm以内、初回21mm、前回確定値は検証用Webの請求書と共通です。幅の確定だけで画像は再生成しません。画像削除では参照を解除し、原画像・加工済み画像・既存画像組・保存済み請求書は保持します。保存失敗、競合、キャンセル、認証切れの編集保護は第3工程と同様です。取引先管理は第5工程の説明を参照してください。請求書へのクラウドマスター適用は第6工程の説明を参照してください。同期・実環境反映は後続工程です。

## 取引先管理（第5工程）

ログインして管理データの取得完了後、歯車の「設定」→「取引先管理」を開きます。共通の顧客マスター画面で登録・検索・編集・削除ができ、同一アカウントの発行者で共有します。既存の customers 管理APIとrevisionによる競合検査を利用します。登録・更新成功後に一覧と詳細を更新し、失敗時は編集内容を保持します。競合時は編集をキャンセルすると管理データを再取得します。認証切れの場合はページを閉じず、同じアカウントで再ログインすると編集中の内容を復元できます。既存の第1工程のSQL/APIを維持します。第5工程時点の配布対象は73件でした。請求書へのマスター適用は第6工程の説明を参照してください。実サーバーへの反映は第7工程です。

## 請求書とクラウドマスターの連携（第6工程）

本人の管理データ取得成功後、共通の「請求書設定」で、発行者情報・振込先情報・請求先情報の各タブから発行者、所属する口座、取引先を選択します。全タブ共通の「適用」で請求書に反映します。ロゴ・印影は既存の画像組IDと表示用PNGを取得して発行者情報と一括適用し、取得失敗や編集中の内容・セッションが変わった場合は適用を中止します。発行者変更で口座を解除し、選択は利用者が行います。発行者メールアドレスはマスターでのみ保持します。請求書の保存は既存の請求書API・画像参照を使用し、保存済みの情報・画像はマスター更新・削除に連動しません。第6工程時点の配布対象は73件で、実配置は第7工程です。

第7-5工程の追加対応では、請求書設定の発行者情報タブの画像カードをElectron版と検証用Web通常版で共通化しました。既存画像APIの登録・取得と共通切り抜き処理を利用し、編集用コピーに画像組IDを保持します。適用と請求書保存は別操作です。請求書側の画像変更は発行者マスターに影響せず、取消や参照解除でも登録済み画像ファイルを自動削除しません。新規共通JSは `js/invoice/invoice-images.js` で、配布対象は74件です。今回のローカル実装に追加SQLやAPI仕様変更はありません。

## クラウド管理DB・API基盤（第1工程）

専用のローカル検証DBでは `schema.sql`、`qa-invoices.sql`、`qa-images.sql` を適用した後に `qa-masters.sql` を同じDBへ適用します。新規4テーブルと画像組の所有者込み一意索引を追加し、既存の4テーブル・データは保持します。実サーバーへのSQL適用・配布は個別に承認されるまで実施しません。DBユーザーには承認された管理テーブルの必要なSELECT/INSERT/UPDATE/DELETE権限が必要です。画像保存先や管理IDは現行の仕様を利用します。

管理APIは検証用 `index.php?mode=masters&resource=issuers|customers|business-settings` のみです。ログイン済みQAセッションと `X-Invoice-CSRF` ヘッダーが全操作に必要です。account_idはセッションから確定し、リクエストでの所有者指定は拒否します。

| 操作 | 形式 |
| --- | --- |
| 発行者・取引先一覧 | GET、cursor省略可、`{records,nextCursor}`、最大100件。発行者cursorは`position:id`、取引先cursorはID |
| 個別取得 | GET、id指定、`{record}` |
| 業務設定取得 | GET、IDなし、`{record}`。未作成はexists:false、revision:null、settings:{} |
| 登録・編集・削除 | POST application/json、`{operations:[{op,id,expectedRevision,data}]}`。単独createは201、その他成功200、`{records,deleted}` |
| 発行者と口座 | 発行者レコードのbankAccounts配列を指定した場合、その全口座を一括保存。省略時は既存口座保持。発行者のrevisionを使用 |
| 業務設定保存・初期化 | IDなし、create/updateのdataは `{settings:{}}` または `{settings:{invoiceMetaPreviewMode:"realtime"}}`（`confirmed` も可）。deleteはrevisionを照合して空設定を保存。他のキー・不正値は拒否。既存JSON列を使用するため追加SQLなし |

発行者・顧客の編集dataは指定項目を更新し、省略項目を保持。新規の未指定テキストは空欄（顧客名は必須）。画像は `logo` / `seal` に `null` または `{versionId}` を指定、所有者・用途・ファイル・印影幅を検査します。銀行口座は同一発行者の配列内でIDを保持します。保存済み請求書や画像はマスター削除に連動して削除されません。更新/削除のexpectedRevisionは正の10進文字列、古い値は409で拒否し、一括操作の途中失敗では全件ロールバック。POSTの最大容量は256 KiBです。詳細な項目・物理構造はROADMAP.md、エラーの検証結果はTESTING.mdを参照してください。

### 振込先の直接登録との互換性（基本操作共通化 第6工程）

口座の details_json に任意の bankType を保持します。新規の直接登録は bankName と bankType を分離し、旧形式は自動変換しません。種類の省略は既存値を継承し、旧口座で未記録なら項目を追加しません。明示する場合は32文字以内・制御文字なし・選択肢8種類を検証します。追加SQLは不要です。
既存APIでは発行者の bankAccounts を送ると配列外の口座は削除されます。追加時は対象を再取得し、全口座を元のIDと順序のまま保持して末尾に追加し、取得した更新番号を指定します。409後は再確認が必要です。
将来の承認済み配置では、旧PHPが追加項目を拒否するため、先に public/masters.php、次に共通JS、最後に app/index.html の順で更新し、開いたままの画面を再読み込みします。旧クライアントでは新しい金融機関の種類の表示を確認できないため、切替中は口座の編集を避けてください。

ローカル検証で既存4テーブル保持・SQL再適用（3回）・管理API8件・既存認証/請求書/画像API11件が合格しています。実サーバーのMariaDB 10.11/PHP 8.2向けには共通のInnoDB/JSON/外部キー/SQLおよびPHP 8.2対応の構文を採用しました。実サーバーでの適用・動作は未確認です。

架空の表示名・メールアドレス・パスワードで、登録・ログイン・ログアウトを確認する内部試作です。既存の invoice-qa と利用者A・Bのデータはそのまま使えます。

## ローカルでの配置と起動

1. PHP 8.2以降（PDO MySQL拡張付き）とMySQL 8系を使います。MySQLはローカルで起動し、管理用の接続で `schema.sql` を実行します。専用DBは `invoice_cloud_auth_qa`、登録先は `invoice_qa_registered_accounts` です。
2. この専用テーブルへの `SELECT` と `INSERT` 権限を持つ検証用DBユーザーを作ります。以下の環境変数を設定した端末から、`cloud-auth-qa` フォルダーでPHPを起動します。MySQLのポートが3306以外なら `INVOICE_CLOUD_QA_DB_PORT` を指定します。

   ```powershell
   $env:INVOICE_CLOUD_QA_ENABLED = '1'
   $env:INVOICE_CLOUD_QA_DB_USER = '<検証用DBユーザー>'
   $env:INVOICE_CLOUD_QA_DB_PASSWORD = '<検証用DBパスワード>'
   php -S 127.0.0.1:8088 -t public
   ```

3. 同じ端末のブラウザーで `http://127.0.0.1:8088/` を開きます。登録後、ログイン欄に同じメールアドレスとパスワードを入力します。画面に表示名が出たら「ログアウト」で終了できます。

ブラウザーに配信するファイルは `public/index.php` と `public/style.css` です。スキーマとテストはドキュメントルートの外に置きます。PHP側もループバック接続と明示的な有効化を確認します。

## スターサーバーでの手動検証

1. 検証対象ドメインの `public_html/invoice-cloud-auth-qa/` を作り、空の段階でサーバーパネルの「アクセス制限」（旧プランでは「パスワード制限」）を有効にします。自分専用のBASIC認証ユーザーを追加し、HTTPSで未認証のアクセスが `401` になることを確認します。以降も検証URLはHTTPSで開きます。
2. サーバーパネルで既存の invoice-qa とは別の検証専用DBと専用MySQLユーザーを作り、そのDBへのアクセス権を付けます。phpMyAdminで作成した専用DBを選択してから、次のSQLを実行します。ローカル向けの `schema.sql` にあるDB作成・選択文はサーバーパネルとphpMyAdminでの操作に置き換えます。

   ```sql
   CREATE TABLE IF NOT EXISTS invoice_qa_registered_accounts (
       id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
       display_name VARCHAR(80) NOT NULL,
       email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
       password_hash VARCHAR(255) NOT NULL
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
   ```

3. `public/index.php` と `public/style.css` を、保護した `public_html/invoice-cloud-auth-qa/` に配置します。対象ドメインでPHP 8.2以降とPDO MySQL拡張を使用します。
4. 設定見本を手元で複製し、`invoice-cloud-auth-qa-config.json` として `public_html` の外側、同じドメインフォルダー直下に配置します。`host` は `localhost`、DB名とユーザー名はサーバーパネルに表示される完全名を指定します。最初は `enabled: false` のままにし、BASIC認証で保護されていることを確認したら `true` に変更します。この配置では環境変数を設定する必要はありません。
5. HTTPSの `/invoice-cloud-auth-qa/` を開き、BASIC認証を通過したあとで架空のアカウントを登録・検証します。検証を終了したら設定を `enabled: false` に戻します。

設定なし・無効・不正、またはHTTPSを使わないリクエストには、PHPが画面を出さず `404` を返します。サーバーがPHPに渡すHTTPS状態を判定に使います。

| ファイル | 配置先 |
| --- | --- |
| `public/index.php`、`public/style.css` | `public_html/invoice-cloud-auth-qa/` |
| 見本から作成した `invoice-cloud-auth-qa-config.json` | ドメインフォルダー直下（`public_html` の外） |
| `README.md`、`schema.sql`、`qa-flows.cjs`、`invoice-cloud-auth-qa-config.example.json` | 手元に保管 |

## 自動確認

`qa-flows.cjs` は認証、画像なし請求書の本人取得・別アカウント拒否、新旧印影幅の検証、サーバー向け設定の検証の4件です。全件の実行には下記の「検証用Webの請求書保存・読込」のローカル結合テスト用配置と専用DBを使用します。別ポートを使う場合は `INVOICE_CLOUD_QA_TEST_URL` に同じ端末のURLを指定します。PHPがPATHにない場合は `INVOICE_CLOUD_QA_PHP` に実行ファイルを指定します。個別の検証内容、件数、実行条件は [TESTING.md](../TESTING.md) を参照してください。

## 共通の請求書画面でのログイン検証

配置が承認されたら、実装と確認の対象を [PROGRESS.md](../PROGRESS.md) で照合します。BASIC認証を有効にした `public_html/invoice-cloud-auth-qa/` に検証用PHPの `public/index.php` を置き、請求書アプリの `index.html` と参照する `js/`・`css/` をその下の `app/` に相対パスを保って配置します。既存の `style.css`、BASIC認証設定、公開フォルダー外のDB接続設定を使用します。

1. HTTPSで `/invoice-cloud-auth-qa/app/` と `/invoice-cloud-auth-qa/index.php?mode=session` を開き、両方でBASIC認証が要求されることを確認します。
2. 請求書画面の右上から「アカウント登録」を選ぶと、既存PHPの登録欄が別タブで開きます。架空のアカウントを登録し、元の画面でログインします。誤ったパスワードでは未ログインのまま、正しいパスワードでは右上に表示名が出て、画面を再読み込みしても表示されることを確認します。
3. 同じ右上メニューからログアウトします。「ログイン」「未ログイン」に戻り、再読み込みしてもその状態が続くことを確認します。

セッションCookieの有効範囲は `/invoice-cloud-auth-qa/` です。共通画面は同じHTTPSオリジンのPHPに接続します。検証状況は [PROGRESS.md](../PROGRESS.md) に記録します。

## 公開予定の `/invoice/` の配置

サーバーへの反映が承認されたら、以下を同じHTTPSオリジンに配置します。

| 配置するもの | サーバー上の配置先 |
| --- | --- |
| 共通の [index.html](../index.html)、`js/`、`css/` | `public_html/invoice/` に相対パスを保って配置 |
| `cloud-auth-qa/public/index.php` と `style.css` | `public_html/invoice/auth/` |
| 公開用のDB接続設定 `invoice-auth-config.json` | `public_html` と同じ階層のドメインフォルダー直下 |

1. 旧 `public_html/invoice/index.php` は、配置作業時に公開フォルダー外へ退避します。`/invoice/` の既定ファイルを `index.html` にし、必要ならホスト側で `DirectoryIndex index.html` を指定します。`/invoice/` と `/invoice/index.html` の両方で同じ請求書画面が開くことを確認します。
2. [設定見本](invoice-cloud-auth-qa-config.example.json) から `invoice-auth-config.json` を用意します。手元の検証では一時MySQLを使います。実サーバーでは公開用DBと利用範囲を決めてから設定を有効にします。従来の検証用設定は `invoice-cloud-auth-qa-config.json` のまま使います。
3. 公開用画面は `/invoice/auth/index.php?mode=session` で認証状態・ログイン・ログアウトを扱い、登録欄は `/invoice/auth/index.php#registration` で開きます。公開用セッション名は `invoice_cloud_auth`、Cookieの適用範囲は `/invoice/auth/` です。従来の検証用URLとCookieの範囲は維持します。
4. 公開設定は別工程で確認します。一般利用時は `/invoice/` がBASIC認証なしで開けることを確認し、既存の `/invoice-cloud-auth-qa/` のBASIC認証は維持します。公開用の登録・ログイン・ログアウト、および未ログイン時の作成・印刷をHTTPSで確認します。

## 検証用Webの請求書保存・読込

検証専用DBを選択し、既存の `invoice_qa_registered_accounts` を用意した後に [qa-invoices.sql](qa-invoices.sql) を適用します。検証用DBユーザーで `invoice_qa_invoices` に対する `SELECT`、`INSERT`、`UPDATE` ができることを確認します。上書きに伴うテーブル定義の変更はありません。

| 配置するもの | 検証サーバー上の配置先 |
| --- | --- |
| `cloud-auth-qa/public/index.php`、`cloud-auth-qa/public/invoices.php` | `public_html/invoice-cloud-auth-qa/` |
| 共通の `index.html` | `public_html/invoice-cloud-auth-qa/app/index.html` |
| `js/invoice/cloud-invoices.js`、`js/invoice/invoice-ui.js`、`js/issuer/issuer-image.js`、`js/settings/cloud-auth-client.js`、`js/settings/account-menu.js` | `public_html/invoice-cloud-auth-qa/app/` 配下に同じ相対パスで配置 |

検証用PHPの `index.php?mode=invoices` はログインセッションと同セッションのCSRFトークンを確認します。保存は請求書 `appState` 1件をJSONで受け付けます（上限256 KiB）。従来のBase64形式のロゴ・印影は表示用PNGに限り、デコード後1点64 KiB、縦横それぞれ1,024pxまでです。第5工程の画像参照方式は後述を参照してください。画像のデコード検査にPHPのGD拡張を使うため、配置前にPNG読み込みを有効にしてください。画像付き保存でもテーブル定義は同じです。

第5工程以前の切り抜き確定では、表示用PNGが上限を超える場合にブラウザーで選択範囲全体を縮小してから保存していました。この変更の差し替え対象は、`public_html/invoice-cloud-auth-qa/app/` 配下の `js/invoice/cloud-invoices.js` と `js/issuer/issuer-image.js` です。

印影のmm設定では `issuerSealDisplayWidthMm` を追加し、PHPが5〜30の整数を検証します。当時の切り抜きでは350dpi相当を目標に縮小しました。旧pxの請求書は従来の幅で表示します。この工程の差し替え対象は `app/index.html`、`app/js/invoice/cloud-invoices.js`、`app/js/preview/preview.js`、`app/css/invoice/document.css`、検証用直下の `invoices.php` です。

初期値と印影高さ制限の修正では新mm形式の高さを30mm以内とし、上限超過の保存済み画像の印刷を保護します。差し替え対象は `app/js/invoice/cloud-invoices.js`、`app/js/preview/preview.js`、`app/js/output/print.js`、`app/css/output/print.css`、検証用直下の `invoices.php` です。ローカルのChrome回帰テストは `node --test cloud-auth-qa/seal-height-headless.cjs` で実行できます。既定パス以外のChromeを使う場合は `INVOICE_QA_CHROME` に実行ファイルを指定します。

印影の乗算表示はWeb版とElectron版の共通帳票に適用します。検証サーバーでの差し替え対象は `app/js/preview/preview.js`、`app/js/issuer/issuer-image.js`、`app/css/invoice/document.css` です。透過PNGと白背景PNGを使用でき、既存の画像・幅・高さ・容量の検査を適用します。

2026-12-18の利用者報告により、印影関連の変更をスターサーバーの検証環境に配置し、手動確認の範囲で問題がなかったことを確認しています。実機プリンターでの物理寸法・色再現性は未確認です。詳細は [PROGRESS.md](../PROGRESS.md) と [ROADMAP.md](../ROADMAP.md) を参照してください。

2026-12-19、第3工程で共通のmm寸法処理を `app/js/common/seal-dimensions.js` として追加し、Electron版にも適用しました。検証用Webの画像加工・PHPの容量制限は従来どおりです。今後共通画面を差し替える場合は同ファイルと、これを参照する共通HTML・JSを合わせて配置してください。今回の変更はローカル確認までで、スターサーバーへの反映は未実施です。

POSTでIDを省略すると新規保存し、IDを指定すると本人の同じ1件を上書きします。一覧は新規登録が新しい順に50件ずつ表示し、画像データを含めません。取得や上書きではセッションのアカウントIDも検索条件に含め、別アカウントと存在しない請求書には同じ `404` を返します。

ローカルの結合テストでは一時DBに `schema.sql` と `qa-invoices.sql` を順に適用します。一時ドキュメントルートの `invoice-cloud-auth-qa/` に `public/` の中身、同階層の `app/` に共通HTML・JS・CSSを配置します。`php -S 127.0.0.1:8088 -t <一時ドキュメントルート>` で起動し、`INVOICE_CLOUD_QA_TEST_URL=http://127.0.0.1:8088/invoice-cloud-auth-qa/` を設定して `node --test cloud-auth-qa/qa-flows.cjs` を実行します。ブラウザーではAで入力・保存し、再読み込み後に一覧から開いて入力とプレビュー合計を比較します。Bの一覧にAの請求書が表示されないことも確認します。

## Web画像ファイル管理基盤（第4工程）

検証用URLの `index.php?mode=images` に独立したAPIを追加しました。第4工程では請求書保存、既存のBase64画像、共通画面を従来どおり使用しました。画像管理APIを使用する前に以下を使い捨てのローカル環境で検証します。

1. PHP 8.2以降、PDO MySQL、GD（利用する画像形式を実際にデコードできること）、MySQL 8系を用意し、専用DBへ `schema.sql`、`qa-invoices.sql`、[qa-images.sql](qa-images.sql) を適用します。画像テーブルのSELECT・INSERT、原画像フラグのUPDATE、登録アカウント行の `SELECT ... FOR UPDATE` に必要な権限を確認します。実障害の結合テストでは専用DBでTRIGGER権限も必要です。
2. ドキュメントルート外の絶対パスに専用画像ディレクトリを作成し、PHP実行ユーザーだけが書き込める状態にします（POSIXではルート0700を推奨）。リンクや相対パス、公開領域の内部・祖先、存在しない保存先は拒否されます。同一ディレクトリ内のハードリンク、`fsync`、ファイルのアクセス制御が利用可能かを確認します。
3. ローカルでは `INVOICE_CLOUD_QA_IMAGE_DIRECTORY` に上記の絶対パスを指定します。承認後にスターサーバーで検証する場合は、従来の公開領域外 `invoice-cloud-auth-qa-config.json` の `image_storage_directory` に、実際に確認した専用の絶対パスを設定します。設定見本は空欄です。設定なし・不正の場合は画像APIだけが503で停止します。公開領域内に画像は置きません。
4. 後日の配置対象はBASIC認証を維持した `public_html/invoice-cloud-auth-qa/` の `index.php` と `images.php`、既存の `invoices.php`・`style.css`。SQLは専用DBに対して手動実行し、テスト・設定見本は手元に保管します。公開用 `/invoice/auth/` に画像APIは提供しません。サーバーへの反映は今回未実施です。

保存先の構造は次のとおりです。ID、ハッシュ、ファイルパスを利用者の入力から組み立てることはありません。

```text
<設定済みの専用画像ディレクトリ>/
  account-<セッションのアカウントID>/
    <SHA-256>.bin
    .upload-<ランダム値>   (登録処理中のみ)
```

`invoice_qa_image_assets` は画像ID、所有者、SHA-256、MIME、バイト数、幅・高さ、原画像登録の有無を管理します。同一所有者と同一ハッシュの組は一意です。`invoice_qa_image_versions` は組のID、所有者、原画像ID、加工済み画像ID、用途（logo/seal）を持ち、複合外部キーで両画像の所属を一致させます。画像本体はファイルに分離し、PNG原画像と加工結果が同じ場合も同じバイト列を再利用します。

全APIで既存セッションCookieと `mode=session` の応答で取得した `X-Invoice-CSRF` ヘッダーが必要です。画像登録は対応MIMEの生バイナリをPOST本文に送ります。

| HTTP | `mode=images` に追加するクエリ | 結果 |
| --- | --- | --- |
| POST | `action=original` | 原画像の `asset` |
| POST | `action=processed&originalId=<ID>&kind=logo` または `seal` | 原画像、加工済み画像、用途を含む `version` |
| GET | `action=asset&id=<ID>` | `asset` の管理情報 |
| GET | `action=hash&sha256=<64桁の小文字16進数>` | 本人の重複画像の `asset` |
| GET | `action=version&id=<組のID>` | 同じ `version` |
| GET | `action=content&id=<ID>` | 保存した画像のバイナリ |

本人以外のID・ハッシュまたは不存在は404、未ログインは401、CSRF不正は403。形式・寸法・容量・実デコードを検査した一時ファイルを、SHA-256を用いて上書きせず配置します。登録は所有者ごとのDBトランザクションで確定します。DB失敗時に完全な未参照ファイルが残る可能性がありますが、DBの確定行がないため取得できず、同一画像の再試行で再利用します。ファイル・DBの既存データは保持します。削除API・自動削除は設けません。

暫定上限は新規画像1点16 MiB・1,600万画素です。10MB程度の画像を想定しつつ、サーバー側ではElectronより小さなデコード予算を取ります。RGBA二面分を8バイト/画素として見積もり、192 MiBまたはPHP `memory_limit` の小さい方から現在使用量、作業余裕16 MiB、圧縮画像2面分を差し引きます。`post_max_size` が小さい場合は容量上限も下げます。加工済みPNGは印影709×709px、ロゴ750×350px以内です。GDによるPNG・JPEG・WebP・GIF・BMPの検査は実行環境の対応範囲に依存します。これは暫定的な予算であり、実環境の安全性や取り込み性能を保証する測定結果はありません。

新規結合テストは使い捨てのループバックDBでのみ実行します。ローカルのDB環境変数を設定した後、リポジトリルートで以下を実行してください。合成データが残るため検証終了後は使い捨てDBを破棄してください。

```powershell
$env:INVOICE_CLOUD_QA_IMAGE_TEST_DB = '1'
node --test cloud-auth-qa/qa-images-flows.cjs
```

テストは一時ファイル・PHPサーバー・セッションを自ら用意します。今回はPHP、MySQL/MariaDB環境が確認できず新規5件と既存のPHP結合4件は未実行です。スターサーバー固有のPHPメモリ・HTTP制限、GD形式対応、ファイルシステム機能、アクセス権と実際の負荷は未確認です。

## Web請求書の画像参照（第5工程）

検証用Webの新規登録・再切り抜きは、共通の600dpi相当の加工（印影709×709px、ロゴ750×350px以内、非拡大・縦横比・透過保持）を使用します。画像APIへ原画像をバイナリ送信してサーバー検査を済ませてから切り抜きを開き、加工PNGも個別に送信します。請求書JSONの issuerLogo / issuerSeal ごとに {"versionId":"<組のID>"} を入れます。表示幅は既存のmm/px項目を使用します。読み込み時は画像APIから本人の組情報・加工済みバイナリを取得してプレビューを復元し、原画像は再切り抜き時に取得します。旧Base64画像はそのまま保持し、原画像がない旧画像は元ファイルを選び直します。

画像APIは第4工程の上限（16 MiB・1,600万画素とメモリ予算）を継続し、請求書JSONは256 KiB、旧Base64画像は64 KiB・1,024pxを維持します。新規参照画像はBase64による容量縮小を必要としません。PHPは組の所有者・用途・ファイル整合性・印影高さを検査し、別アカウントのIDを拒否します。不完全な画像登録や請求書保存失敗時に既存請求書を変更しません。登録済みの未参照画像は自動削除しません。DBの追加変更は不要ですが、第4工程のqa-images.sql適用と公開領域外画像ディレクトリの設定が前提です。

検証サーバーへの配置時は、既存のBASIC認証を維持し、検証用直下の images.php と invoices.php、app/index.html、app/js/settings/cloud-auth-client.js、app/js/invoice/cloud-image-client.js、app/js/invoice/cloud-invoices.js を同じ相対パスで揃えます。画像API設定とテーブルが未導入の場合は第4工程の配置手順も実施してください。今回はローカルのみで、実サーバーでの上限・負荷・ファイルシステム条件は未確認です。
ローカル実PHP/DBのAPIテストは既存の常設環境で qa-flows.cjs（4件）と qa-images-flows.cjs（7件）を実行します。実Chrome・PHP・MySQLを通した画面結合テストは専用のローカルQAサーバーと専用DBに対して qa-image-browser.cjs を実行します。常設環境を使う場合は、PowerShell 7で以下のコマンドを実行すると起動、専用DB初期化、1件の画面テスト、停止が行われます。

```powershell
& 'D:\素材\請求書のソフト\ローカル検証環境\Invoke-InvoiceQA.ps1' -Tests 'qa-image-browser.cjs'
```

合成アカウントの登録、画面からのログイン、画像登録・新規保存、再読み込み、画像の組IDの確認、原画像再切り抜き、印影幅変更、上書き、PDF出力を実環境で確認します。Chromeの既定パスが異なる場合は INVOICE_QA_CHROME で指定してください。

## 基本操作共通化の今後の工程（2026-12-23）

第7-5工程の追加ローカル配布は74件SHA-256一致、更新15件・追加1件、追加SQL不要。利用者による手動アップロードと基本操作確認、ChatGPTによるHTTP取得可能70件一致の引き継ぎ報告あり。PHP4件のソース照合は未確認。詳細はPROGRESS.md参照。

基本操作共通化第2工程のローカル実装ではElectron版のヘッダー・一覧・保存状態を共用した。ログイン後は「請求書一覧」から新規作成・開く、共通の「保存」で保存する。取得済み件数と「さらに表示」で既存のページ取得を利用する。第3工程の請求書削除・更新日時・発行日・全件数対応は後述の実装・移行手順を参照する。第2工程の配布対象は74件のまま、追加SQL/API変更なし。今回の実環境反映は未実施。第2工程時点の請求書APIは一覧・取得・新規・上書きのみであった。第3工程で削除・更新日時を追加した。現行の配置手順と本人限定のアクセス制御、画像参照を維持する。

## 共通化第3工程：請求書削除・更新日時・SQL移行

新規環境は既存のschema.sqlと更新済みqa-invoices.sql、qa-images.sql、qa-masters.sqlの順で構築する。既存の専用QAデータベースには、事前にphpMyAdminで対象DBを選択し、構造とデータを含むSQLをエクスポートして安全な非公開場所に保存する。最新の画像保存フォルダーと設定も別途バックアップし、対象DB・件数・外部キーを記録する。次に `qa-invoices-migration.sql` を選択済みQA DBで実行する。各列・索引はinformation_schemaで存在を確認してから追加するため再適用可能。旧行のupdated_atはNULL、内容・参照ID・外部キーは維持する。sort_atは更新日時または作成日時を参照する生成列で、旧行の更新日時を補完しない。既存のcreated_atと帳票のissueDateも維持する。

適用後はupdated_at（TIMESTAMP(6) NULL）、sort_at（生成列）、索引invoice_qa_invoices_by_updated(account_id,sort_at,id)および既存制約・件数を確認してから、新しいPHPと共通JSを配置する。SQLは公開フォルダーへアップロードしない。途中失敗時は既存データを確認して修正済みSQLを再適用できる。復旧が必要ならアクセスを停止し、現在のDBと画像を保全してからバックアップを別の隔離DBへ復元・照合する。バックアップ取得後の保存・削除や更新日時を失うため、既存DBへの復元や列削除は個別承認を得て行う。

請求書APIのPOST action=delete&id=対象ID は認証、CSRF、所有者を検査し該当する1件のみ削除する。不存在・他者IDは404、不正操作/IDは400。原画像・加工済み画像・マスターは残る。新規・上書き保存でサーバーUTCのupdated_atを記録し、失敗時は変更しない。GET一覧はissueDate、updatedAt（旧行はnull）、total（本人の全件数）を返し、sort_atとIDの降順で50件ずつ取得する。nextBeforeは日時とIDを含む不透明なカーソルとして送り返す。保存・削除後は先頭から再取得する。他の端末で別途変更された場合は一覧を開き直す。日付表示は共通のElectron方式を利用。MariaDB 10.11系で利用可能なDDL構造を採用するが、実サーバーの実行は別途承認後とする。
