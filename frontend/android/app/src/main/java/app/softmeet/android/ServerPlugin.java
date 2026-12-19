package app.softmeet.android;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.net.URI;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

@CapacitorPlugin(name = "SoftMeetServer")
public class ServerPlugin extends Plugin {
    static final String SETUP = "setup.invalid";

    @PluginMethod
    public void select(PluginCall call) {
        String origin = call.getString("origin", "");
        String host = null;
        if (!origin.isEmpty()) {
            try {
                URI uri = URI.create(origin);
                if (!"https".equals(uri.getScheme()) || uri.getHost() == null ||
                    uri.getRawUserInfo() != null || uri.getPort() > 65535 || uri.getPort() == 0 ||
                    !origin.equals("https://" + uri.getRawAuthority()) || SETUP.equals(uri.getHost())) {
                    throw new IllegalArgumentException();
                }
                host = uri.getRawAuthority();
                verify(uri);
            } catch (Exception error) {
                call.reject("Server SoftMeet non raggiungibile. Verifica indirizzo, rete e certificato HTTPS.");
                return;
            }
        }
        SharedPreferences prefs = getContext().getSharedPreferences("server", Context.MODE_PRIVATE);
        if (!prefs.edit().putString("host", host).commit()) {
            call.reject("Impossibile salvare il server.");
            return;
        }
        call.resolve();
        getActivity().runOnUiThread(() -> getActivity().recreate());
    }

    private static void verify(URI origin) throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection) origin.resolve("/api/state").toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(6000);
        connection.setReadTimeout(6000);
        connection.setUseCaches(false);
        connection.setRequestProperty("Accept", "application/json");
        try {
            if (connection.getResponseCode() != 200) throw new IllegalArgumentException();
            try (InputStream input = connection.getInputStream()) {
                byte[] buffer = new byte[65536];
                int size = 0;
                while (size < buffer.length) {
                    int count = input.read(buffer, size, buffer.length - size);
                    if (count < 0) break;
                    size += count;
                }
                JSONObject state = new JSONObject(new String(buffer, 0, size, java.nio.charset.StandardCharsets.UTF_8));
                if (!state.has("me") || state.optJSONArray("people") == null ||
                    state.optJSONArray("rooms") == null) throw new IllegalArgumentException();
            }
        } finally {
            connection.disconnect();
        }
    }
}
