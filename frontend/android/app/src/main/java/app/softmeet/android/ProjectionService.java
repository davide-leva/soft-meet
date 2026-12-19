package app.softmeet.android;

import android.app.*;
import android.content.Intent;
import android.media.projection.MediaProjection;
import android.os.*;
import android.util.DisplayMetrics;
import android.util.Log;
import org.webrtc.*;
import java.util.Collections;

// A device-local WebRTC connection supplies the WebView with a real video
// track. LiveKit publishes it on the existing participant, without a second token.
public class ProjectionService extends Service implements PeerConnection.Observer {
    private final Handler main = new Handler(Looper.getMainLooper());
    private ResultReceiver receiver;
    private PeerConnectionFactory factory;
    private PeerConnection peer;
    private VideoSource source;
    private VideoTrack video;
    private ScreenCapturerAndroid capture;
    private SurfaceTextureHelper texture;
    private EglBase egl;
    private boolean answered;
    private final StringBuilder candidates = new StringBuilder();
    private final Runnable timeout = this::stopSelf;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if ("stop".equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        receiver = intent.getParcelableExtra("receiver");
        try {
            String channel = "screen";
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(channel, "Condivisione schermo", NotificationManager.IMPORTANCE_LOW));
            PendingIntent stop = PendingIntent.getService(this, 0,
                new Intent(this, ProjectionService.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
            startForeground(1, new Notification.Builder(this, channel)
                .setSmallIcon(android.R.drawable.ic_menu_view)
                .setContentTitle("SoftMeet sta condividendo lo schermo")
                .setOngoing(true).addAction(0, "Interrompi", stop).build());
            main.postDelayed(timeout, 20000);
            start(intent.getParcelableExtra("permission"), intent.getStringExtra("offer"));
        } catch (RuntimeException e) {
            Log.e("SoftMeet", "Screen capture failed", e);
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void start(Intent permission, String offer) {
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(this)
            .createInitializationOptions());
        egl = EglBase.create();
        PeerConnectionFactory.Options options = new PeerConnectionFactory.Options();
        // Both peers live on the same device. Android VPN monitoring can hide all host candidates.
        options.disableNetworkMonitor = true;
        factory = PeerConnectionFactory.builder().setOptions(options)
            .setVideoEncoderFactory(new DefaultVideoEncoderFactory(egl.getEglBaseContext(), true, false))
            .createPeerConnectionFactory();
        peer = factory.createPeerConnection(new PeerConnection.RTCConfiguration(Collections.emptyList()), this);
        source = factory.createVideoSource(true);
        texture = SurfaceTextureHelper.create("SoftMeetProjection", egl.getEglBaseContext());
        capture = new ScreenCapturerAndroid(permission, new MediaProjection.Callback() {
            @Override public void onStop() { main.post(ProjectionService.this::stopSelf); }
            @Override public void onCapturedContentResize(int width, int height) {
                main.post(() -> resize(width, height));
            }
        });
        capture.initialize(texture, this, source.getCapturerObserver());
        DisplayMetrics metrics = getResources().getDisplayMetrics();
        capture.startCapture(metrics.widthPixels, metrics.heightPixels, 15);
        resize(metrics.widthPixels, metrics.heightPixels);
        video = factory.createVideoTrack("screen", source);
        peer.addTrack(video, Collections.singletonList("screen"));
        peer.setRemoteDescription(new Negotiation() {
            @Override public void onSetSuccess() {
                main.post(() -> {
                    if (peer == null) return;
                    peer.createAnswer(new Negotiation() {
                        @Override public void onCreateSuccess(SessionDescription answer) {
                            main.post(() -> {
                                if (peer != null) peer.setLocalDescription(new Negotiation(), answer);
                            });
                        }
                    }, new MediaConstraints());
                });
            }
        }, new SessionDescription(SessionDescription.Type.OFFER, offer));
    }

    private void resize(int width, int height) {
        if (capture == null || width <= 0 || height <= 0) return;
        double scale = Math.min(1, 1280.0 / Math.max(width, height));
        int w = Math.max(2, (int) (width * scale) & ~1);
        int h = Math.max(2, (int) (height * scale) & ~1);
        capture.changeCaptureFormat(w, h, 15);
        source.adaptOutputFormat(w, h, 15);
    }

    private class Negotiation implements SdpObserver {
        public void onCreateSuccess(SessionDescription sdp) {}
        public void onSetSuccess() {}
        public void onCreateFailure(String error) { main.post(ProjectionService.this::stopSelf); }
        public void onSetFailure(String error) { main.post(ProjectionService.this::stopSelf); }
    }

    @Override public void onIceGatheringChange(PeerConnection.IceGatheringState state) {
        if (state != PeerConnection.IceGatheringState.COMPLETE) return;
        main.post(() -> {
            if (peer == null || answered) return;
            answered = true;
            Bundle data = new Bundle();
            String sdp = peer.getLocalDescription().description;
            if (!sdp.contains("a=candidate:")) sdp += candidates.toString();
            if (!sdp.contains("a=candidate:")) { stopSelf(); return; }
            data.putString("answer", sdp);
            receiver.send(Activity.RESULT_OK, data);
        });
    }

    @Override public void onConnectionChange(PeerConnection.PeerConnectionState state) {
        Log.i("SoftMeet", "Projection connection: " + state);
        if (state == PeerConnection.PeerConnectionState.CONNECTED) main.removeCallbacks(timeout);
        if (state == PeerConnection.PeerConnectionState.FAILED || state == PeerConnection.PeerConnectionState.DISCONNECTED)
            main.post(timeout);
    }

    @Override public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (capture != null) {
            if (capture.getMediaProjection() != null) capture.stopCapture();
            capture.dispose();
            capture = null;
        }
        if (peer != null) { peer.dispose(); peer = null; }
        if (video != null) video.dispose();
        if (source != null) source.dispose();
        if (texture != null) texture.dispose();
        if (factory != null) factory.dispose();
        if (egl != null) egl.release();
        if (receiver != null) receiver.send(Activity.RESULT_CANCELED, null);
        super.onDestroy();
    }

    public void onSignalingChange(PeerConnection.SignalingState state) {}
    public void onIceConnectionChange(PeerConnection.IceConnectionState state) {}
    public void onIceConnectionReceivingChange(boolean receiving) {}
    public void onIceCandidate(IceCandidate candidate) {
        main.post(() -> candidates.append("a=").append(candidate.sdp).append("\r\n"));
    }
    public void onIceCandidatesRemoved(IceCandidate[] candidates) {}
    public void onAddStream(MediaStream stream) {}
    public void onRemoveStream(MediaStream stream) {}
    public void onDataChannel(DataChannel data) {}
    public void onRenegotiationNeeded() {}
}
