// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The STOP button on the notice. Not exported: only our own notice reaches it. */
public final class ToyActionReceiver extends BroadcastReceiver {
    static final String ACTION_STOP = "com.bytelight.phone.toys.STOP";
    static final String ACTION_SWIPED = "com.bytelight.phone.toys.SWIPED";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION_STOP.equals(intent.getAction())) ToyHub.get(context).stopFromNotice();
        else if (ACTION_SWIPED.equals(intent.getAction())) ToyService.showAgain();
    }
}
