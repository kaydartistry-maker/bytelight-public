// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.app.KeyguardManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;
import android.os.PowerManager;

import androidx.core.app.NotificationManagerCompat;

/** What the phone itself is doing right now. Read each time, never remembered. */
final class ToyPhone {
    private ToyPhone() {}

    static boolean screenOn(Context context) {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return power != null && power.isInteractive();
    }

    static boolean locked(Context context) {
        KeyguardManager keyguard = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        return keyguard != null && keyguard.isKeyguardLocked();
    }

    /** False as soon as STOP's notice could not show on the lock screen, as far as Android tells an app. */
    static boolean noticeAllowed(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        NotificationChannel channel = channel(context);
        if (channel == null) return Build.VERSION.SDK_INT < Build.VERSION_CODES.O;
        return channel.getImportance() != NotificationManager.IMPORTANCE_NONE
            && channel.getLockscreenVisibility() != android.app.Notification.VISIBILITY_SECRET;
    }

    /** A fingerprint of the settings the lock test was done with, so changing one asks for it again. */
    static String noticeSettings(Context context) {
        NotificationChannel channel = channel(context);
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
            + "/" + (channel == null ? "none" : channel.getImportance() + "/" + channel.getLockscreenVisibility());
    }

    private static NotificationChannel channel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null;
        ToyService.makeChannel(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        return manager == null ? null : manager.getNotificationChannel(ToyService.CHANNEL_ID);
    }

    /**
     * Unplugged, dark and lying still for long: then Android ignores wake locks,
     * unless she set the app's battery use to unrestricted.
     */
    static boolean asleep(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false;
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return power != null && power.isDeviceIdleMode() && !power.isIgnoringBatteryOptimizations(context.getPackageName());
    }
}
