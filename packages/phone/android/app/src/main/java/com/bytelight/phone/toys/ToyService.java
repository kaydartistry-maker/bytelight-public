// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.bytelight.phone.MainActivity;
import com.bytelight.phone.R;

/**
 * Keeps the app alive while control is on, and carries STOP outside it: on the
 * notice (the lock screen's STOP) and on the floating button. It starts from an
 * open app, only after the owner's yes, and it leaves when nothing is running.
 */
public final class ToyService extends Service implements ToyHub.Watcher {
    private static final String TAG = "BytelightToys";
    public static final int NOTIFICATION_ID = 4107;
    static final String CHANNEL_ID = "bytelight_toy_stop";
    /**
     * Longer than anything can play without a word from the owner. Control may
     * last all day, and keeping the processor up for that would empty the phone,
     * so it is only kept up this long from the last thing that happened.
     */
    private static final long WAKE_MS = (ToyLimits.TOP_COMMAND_SECONDS + 5 * 60) * 1000L;
    /** After the app is swiped away: time for zero to land before the link is let go. */
    private static final long CLOSING_MS = 3_000;

    private static ToyService live;
    private static boolean startInFlight = false;
    private static boolean stopWanted = false;

    private final Handler main = new Handler(Looper.getMainLooper());
    private ToyFloat floating;
    private String noticed = null;
    private PowerManager.WakeLock wake;
    private long heldSince = 0;
    /** Swiped away, and waiting for zero to land. */
    private boolean closing = false;
    /** Told to go. Android destroys it a moment later, and a new start in between gets a new one. */
    private boolean leaving = false;

    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            ToyHub.get(context).checkAway();
            holdAwake();
            onToysChanged();
        }
    };

    /** False when Android would not even take the request. */
    static boolean start(Context context) {
        stopWanted = false;
        if (live != null && !live.leaving) {
            ToyHub.get(context).serviceIsUp();
            return true;
        }
        if (startInFlight) return true;
        try {
            startInFlight = true;
            ContextCompat.startForegroundService(context, new Intent(context, ToyService.class));
            return true;
        } catch (RuntimeException refused) {
            startInFlight = false;
            Log.e(TAG, "Android would not start the toy service", refused);
            return false;
        }
    }

    static void stop(Context context) {
        if (startInFlight) {
            // Android is owed a foreground service first. It stands down once it is up.
            stopWanted = true;
            return;
        }
        if (live != null && !live.closing && !live.leaving) {
            live.leaving = true;
            live.stopSelf();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        boolean up;
        try {
            makeChannel(this);
            Notification notice = notice();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notice,
                    android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
            } else {
                startForeground(NOTIFICATION_ID, notice);
            }
            up = true;
        } catch (RuntimeException refused) {
            Log.e(TAG, "Android refused the toy's foreground service", refused);
            up = false;
        }
        startInFlight = false;
        ToyHub hub = ToyHub.get(this);
        if (!up || stopWanted) {
            stopWanted = false;
            stopSelf();
            if (!up) hub.serviceRefused();
            return START_NOT_STICKY;
        }
        if (live != this) {
            live = this;
            floating = new ToyFloat(this);
            holdAwake();
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_SCREEN_OFF);
            filter.addAction(Intent.ACTION_SCREEN_ON);
            filter.addAction(Intent.ACTION_USER_PRESENT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) filter.addAction(PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED);
            ContextCompat.registerReceiver(this, screen, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
            hub.watch(this);
        }
        hub.serviceIsUp();
        onToysChanged();
        // Never brought back by Android: control only ever starts with the owner.
        return START_NOT_STICKY;
    }

    @Override
    public void onToysChanged() {
        if (live != this) return;
        ToyHub hub = ToyHub.get(this);
        // In the same breath as every write, so nothing ever moves while the phone could doze past its end.
        if (hub.guard().busy()) holdAwake();
        try {
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            // A play changes its level several times a second; the notice only when its words do.
            String words = ToyWords.notice(hub.guard(), hub.isTestingLock());
            if (manager != null && !words.equals(noticed)) {
                manager.notify(NOTIFICATION_ID, notice());
                noticed = words;
            }
        } catch (RuntimeException refused) {
            Log.e(TAG, "Could not refresh the STOP notice", refused);
        }
        boolean away = !hub.isAppOnScreen() && hub.isActive() && ToyPhone.screenOn(this) && !ToyPhone.locked(this);
        if (!away) {
            floating.hide();
        } else if (!floating.show() && hub.guard().isOpen()) {
            // Allowed or not, there is no STOP on screen, so the toy may not go on.
            hub.stop("no-floating-stop");
        }
    }

    /** Swiped away from the recent apps. Going home or locking does not come through here. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        closing = true;
        ToyHub hub = ToyHub.get(this);
        hub.endLockTest();
        hub.stopIfActive("closed");
        long until = android.os.SystemClock.elapsedRealtime() + CLOSING_MS;
        main.post(new Runnable() {
            @Override public void run() {
                boolean late = android.os.SystemClock.elapsedRealtime() >= until;
                if (hub.isActive() && !late) {
                    main.postDelayed(this, 100);
                    return;
                }
                // With no answer the toy keeps its link, and the service keeps
                // sending zero from the notice she can still press.
                if (hub.isActive()) {
                    closing = false;
                    return;
                }
                hub.release();
                stopSelf();
            }
        });
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration turned) {
        super.onConfigurationChanged(turned);
        if (floating != null) floating.turned();
    }

    @Override
    public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (live == this) {
            live = null;
            ToyHub.get(this).unwatch(this);
            unregisterReceiver(screen);
            floating.hide();
            if (wake != null && wake.isHeld()) wake.release();
            // Android took the service while control was on: nothing outside the
            // app shows STOP any more. A replacement already on its way is fine.
            if (!startInFlight) ToyHub.get(this).stopIfActive("service");
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    /** End times are kept by the app, so the processor may not sleep past one. */
    private void holdAwake() {
        long now = android.os.SystemClock.elapsedRealtime();
        if (wake != null && wake.isHeld() && now - heldSince < 60_000) return;
        if (wake == null) {
            PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
            if (power == null) return;
            wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "bytelight:toy-end-times");
            wake.setReferenceCounted(false);
        }
        // Held already, this only moves its end.
        wake.acquire(WAKE_MS);
        heldSince = now;
    }

    static void makeChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "STOP button", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("The STOP button outside the app and on the lock screen");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    /** Says nothing about a toy: it shows on a lock screen other people can see. */
    private Notification notice() {
        ToyHub hub = ToyHub.get(this);
        int immutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | immutable);
        PendingIntent stop = PendingIntent.getBroadcast(this, 1,
            new Intent(this, ToyActionReceiver.class).setAction(ToyActionReceiver.ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT | immutable);
        PendingIntent again = PendingIntent.getBroadcast(this, 2,
            new Intent(this, ToyActionReceiver.class).setAction(ToyActionReceiver.ACTION_SWIPED),
            PendingIntent.FLAG_UPDATE_CURRENT | immutable);

        String line = ToyWords.notice(hub.guard(), hub.isTestingLock());
        // The STOP button sits in the small view too. Android's own action
        // buttons can hide until a notice is pulled open.
        RemoteViews small = new RemoteViews(getPackageName(), R.layout.toy_notice);
        small.setTextViewText(R.id.toy_notice_line, line);
        small.setOnClickPendingIntent(R.id.toy_notice_stop, stop);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_pause)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(line)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(small)
            .addAction(android.R.drawable.ic_media_pause, "STOP", stop)
            .setContentIntent(open)
            .setDeleteIntent(again)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .build();
    }

    /** Newer Android lets her swipe an ongoing notice away. STOP comes straight back. */
    static void showAgain() {
        if (live == null) return;
        live.noticed = null;
        live.onToysChanged();
    }
}
