package app.softmeet.android;

import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    protected void load() {
        String host = getSharedPreferences("server", MODE_PRIVATE).getString("host", ServerPlugin.SETUP);
        config = new CapConfig.Builder(this).setHostname(host).setLoggingEnabled(false).create();
        registerPlugin(ServerPlugin.class);
        registerPlugin(ScreenSharePlugin.class);
        super.load();
        // Keep the bundled UI and session cookies on the same HTTPS origin.
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String path = request.getUrl().getPath();
                if (path != null && path.startsWith("/api/")) return null;
                return super.shouldInterceptRequest(view, request);
            }
        });
    }
}
