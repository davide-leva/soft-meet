package app.softmeet.android;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ResultReceiver;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.*;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ScreenShare")
public class ScreenSharePlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private PluginCall pending;
    private ResultReceiver receiver;

    @PluginMethod
    public void start(PluginCall call) {
        main.post(() -> {
            if (pending != null || receiver != null) {
                call.reject("Condivisione già in corso");
                return;
            }
            pending = call;
            MediaProjectionManager manager = getContext().getSystemService(MediaProjectionManager.class);
            startActivityForResult(call, manager.createScreenCaptureIntent(), "consent");
        });
    }

    @ActivityCallback
    private void consent(PluginCall call, ActivityResult result) {
        if (call == null || call != pending) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            pending = null;
            call.reject("Condivisione annullata", "CANCELLED");
            return;
        }
        receiver = new ResultReceiver(main) {
            @Override protected void onReceiveResult(int code, Bundle data) {
                if (receiver != this) return;
                if (code == Activity.RESULT_OK && pending != null) {
                    pending.resolve(new JSObject().put("answer", data.getString("answer")));
                    pending = null;
                } else {
                    receiver = null;
                    if (pending != null) pending.reject("Cattura non avviata");
                    else notifyListeners("ended", new JSObject());
                    pending = null;
                }
            }
        };
        try {
            getContext().startForegroundService(new Intent(getContext(), ProjectionService.class)
                .putExtra("permission", result.getData()).putExtra("offer", call.getString("offer"))
                .putExtra("receiver", receiver));
        } catch (RuntimeException error) {
            finish();
        }
    }

    private void finish() {
        receiver = null;
        if (pending != null) pending.reject("Condivisione interrotta");
        pending = null;
        getContext().stopService(new Intent(getContext(), ProjectionService.class));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> { finish(); call.resolve(); });
    }

    @Override protected void handleOnDestroy() { finish(); }
}
