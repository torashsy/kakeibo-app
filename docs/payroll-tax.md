# 年間・年末調整の同期

給与画面の「年間・年末調整」は finance_feed.paySlips と annualTaxReports からその場で計算する。集計結果を別の収支や残高として保存しない。暦年・支給済みだけが税金ビューの対象。給与の月表示は従来どおり。

## 給与原本

`paySlips[date|kind]` の gross, deductions, net, earnings, withholdings を検算して保存。控除は天引きを正、控除欄の還付は負に正規化し、gross-deductions=net を満たす。支給欄の還付はその欄に保持する。同じ還付を別の収入へ追加しない。年末調整という語のない一般の支給額調整・社会保険調整を税還付と判断しない。

`taxablePay` は原本が明示する課税支給額がある場合だけ保存する。通勤手当の名称だけで非課税を断定しない。`adjustmentTaxYear` は原本で確認できた精算対象年。1月の年調や「前年」表記は対象年不明なら保留。

## 年単位の原本情報（すべて任意）

`annualTaxReports[YYYY]`:

```json
{
  "payrollComplete": false,
  "certificate": {
    "source": "S-PAYCIAL 源泉徴収票",
    "checkedAt": "ISO-8601",
    "payment": 0,
    "employmentIncome": 0,
    "incomeDeductions": 0,
    "incomeTax": 0,
    "socialInsurance": 0,
    "lifeInsuranceDeduction": 0,
    "earthquakeInsuranceDeduction": 0,
    "housingTaxCredit": 0
  },
  "yearEndAdjustment": {
    "confirmed": true,
    "refund": 0,
    "additional": 0,
    "evidence": "対象年・精算額を確認した原本の種類と支給日"
  }
}
```

例の0は値の形式だけを示す。未記載・未取得はフィールド省略またはnullとし、0で埋めない。certificateの金額は源泉徴収票の該当欄そのもの。内書きの二重加算や社会保険料等の内書き小規模企業共済分の混同に注意する。給与明細と源泉徴収票で事業主・対象年・収入と控除の範囲が同じで、必要な全明細と直接払分も照合できた場合に限りpayrollComplete=true。部分年を通年扱いしない。範囲未確認では差額判定を保留する。

源泉徴収票の年税額だけから還付額を逆算して確定しない。yearEndAdjustmentは実際の精算明細がある場合のみ。複数月精算の年合計を検算する。明細の抽出結果より優先されるが、重複加算されない。税額見積り・税務書類の送信は行わない。

書込前に最新feed/kvをK:へバックアップし、updated_atのCASで当該年の原本フィールドだけをマージする。元明細・手入力・他payload/kvを保持して読戻し照合する。社員番号・氏名・個人番号・原本PDF・認証情報は保存しない。金額と原本の種類・確認日時だけを保持。

参考: 国税庁 No.2675 年末調整の過不足額の精算、令和8年分 給与所得者向け年末調整の案内（2026-12-13確認）。
