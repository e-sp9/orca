package dev.esp9.podchat

import android.app.Activity
import android.os.Bundle
import android.text.SpannableString
import android.text.Spanned
import android.text.style.TextAppearanceSpan
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class SaboHealthRationaleActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val japanese = resources.configuration.locales[0].language == "ja"
    val page = ScrollView(this)
    val padding = (24 * resources.displayMetrics.density).toInt()
    ViewCompat.setOnApplyWindowInsetsListener(page) { view, window ->
      val bars = window.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      window
    }
    page.addView(TextView(this).apply {
      setPadding(padding, padding, padding, padding)
      setTextAppearance(android.R.style.TextAppearance_Material_Body1)
      setLineSpacing(0f, 1.35f)
      val content = if (japanese) """
        Sabo とヘルスコネクト

        Sabo は体重と体脂肪率だけを読み取ります。ヘルスコネクトには書き込みません。

        読み取った記録は、あなたが指定した Webhook URL にだけ送ります。バックグラウンドでの読み取りを許可すると、Sabo を閉じている間も同期します。

        送信先の URL と送信済みの記録を見分けるデータは暗号化して端末に保存します。このほかに保存するのは表示用のホスト名と同期の設定・時刻・結果だけです。測定値そのものは保存しません。

        連携を止めるには、Sabo の「接続先と設定」で自動送信をオフにします。送信先の URL は残ります。同じ画面の「送信先を削除」で消せます。

        権限を取り消すには、ヘルスコネクトの「アプリの権限」で Sabo を選び、読み取りをオフにします。
      """.trimIndent() else """
        Sabo and Health Connect

        Sabo reads only weight and body fat percentage. It never writes to Health Connect.

        Sabo sends these records only to your chosen webhook URL. Background access allows syncing while Sabo is closed.

        Sabo encrypts the webhook URL and the data used to identify sent records on this device. It also stores the hostname for display and the sync settings, times and results. It does not store the measurements themselves.

        Turn off automatic sending in Sabo’s connection settings to stop syncing. The URL stays on this device until you select Remove destination on the same screen.

        To revoke access, select Sabo in Health Connect’s app permissions and disable reading.
      """.trimIndent()
      text = SpannableString(content).apply {
        setSpan(TextAppearanceSpan(context, android.R.style.TextAppearance_Material_Title),
          0, content.indexOf('\n'), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }
    })
    setContentView(page)
  }
}
