// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.app.Application;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import com.component.toymodule.command.control.bean.CommandType;
import com.lovense.sdklibrary.Lovense;
import com.lovense.sdklibrary.LovenseToy;
import com.lovense.sdklibrary.callBack.LovenseError;
import com.lovense.sdklibrary.callBack.OnCallBackBatteryV2Listener;
import com.lovense.sdklibrary.callBack.OnCallBackGetAutoSwitchListener;
import com.lovense.sdklibrary.callBack.OnCommandErrorListener;
import com.lovense.sdklibrary.callBack.OnCommandSuccessListener;
import com.lovense.sdklibrary.callBack.OnConnectListener;
import com.lovense.sdklibrary.callBack.OnSearchToyListener;
import com.lovense.sdklibrary.callBack.OnSendCommandErrorListener;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Lovense's Android SDK 1.7.0 behind ToyDriver. Only compiled when the build was
 * handed their file. Written from the README in their download.
 *
 * It decides nothing about safety. It passes on what the SDK says, and where the
 * README says the SDK may stay silent (a connection that is dropped without a
 * callback) it looks for itself. Every toy has its own Line here, with its own
 * looks and its own answers.
 *
 * The SDK does not say which thread it calls back on, so every callback is
 * brought to the main thread first. Everything below runs there.
 */
public final class LovenseDriver implements ToyDriver {
    private static final String TAG = "BytelightToys";
    /** The SDK stops a search by itself after about 9 seconds. */
    private static final long SEARCH_MS = 15_000;
    /** Stopping a search drops a connection in progress, so the search gets a moment to end. */
    private static final long AFTER_SEARCH_MS = 700;
    private static final long CONNECT_MS = 20_000;
    private static final long LOOK_MS = 500;
    /** How long "connected" waits for "services discovered" before it counts alone. */
    private static final long DISCOVER_MS = 2_000;

    private final Application app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable searchOver = () -> searchDone(null);

    private Listener listener;
    private Lovense sdk;
    /** Goes up with every search, so a late call from an earlier one is ignored. */
    private int searchTurn = 0;
    private boolean searching = false;
    /** One for each toy that is connected or on its way. */
    private final Map<String, Line> lines = new HashMap<>();

    /** Found by name from ToyHub. */
    public LovenseDriver(Application app) { this.app = app; }

    @Override
    public void start(String token, Listener listener) {
        this.listener = listener;
        sdk = Lovense.getInstance(app);
        // Their log could hold the token. It is off by default; this keeps it so.
        sdk.setLogEnable(false);
        sdk.setDeveloperToken(token);
    }

    // ── Searching ───────────────────────────────────────────────────────

    @Override
    public void search() {
        int turn = ++searchTurn;
        searching = true;
        main.removeCallbacks(searchOver);
        main.postDelayed(searchOver, SEARCH_MS);
        sdk.searchToys(new OnSearchToyListener() {
            @Override public void onSearchToy(LovenseToy toy) {
                main.post(() -> {
                    if (turn != searchTurn || toy == null) return;
                    listener.onFound(toy.getToyId(), nameOf(toy));
                });
            }
            @Override public void finishSearch() {
                main.post(() -> { if (turn == searchTurn) searchDone(null); });
            }
            @Override public void onError(LovenseError error) {
                main.post(() -> { if (turn == searchTurn) searchDone("search" + code(error)); });
            }
        });
    }

    private void searchDone(String problem) {
        if (!searching) return;
        searching = false;
        main.removeCallbacks(searchOver);
        listener.onSearchDone(problem);
    }

    @Override
    public void stopSearch() {
        searchTurn++;
        searching = false;
        main.removeCallbacks(searchOver);
        sdk.stopSearching();
    }

    /** Only something to read. The README says not to go by it, and nothing here does. */
    private static String nameOf(LovenseToy toy) {
        for (String name : new String[] { toy.getFullName(), toy.getName(), toy.getDeviceName() }) {
            if (name != null && !name.trim().isEmpty()) return name.trim();
        }
        return null;
    }

    // ── The link ────────────────────────────────────────────────────────

    @Override
    public void connect(String id) {
        drop(id);
        Line line = new Line(id);
        lines.put(id, line);
        main.postDelayed(line::connect, AFTER_SEARCH_MS);
    }

    @Override
    public void disconnect(String id) {
        drop(id);
        sdk.disconnect(id);
    }

    /** What still comes in on its old line is ignored from now on. */
    private void drop(String id) {
        Line line = lines.remove(id);
        if (line != null) main.removeCallbacks(line.look);
    }

    @Override
    public List<ToyPart> parts(String id) {
        Line line = lines.get(id);
        return line == null ? Collections.emptyList() : ToyModel.parts(line.can);
    }

    /** One connection to one toy. A new connection is a new Line. */
    private final class Line implements OnConnectListener {
        final String id;
        final ToyAnswers answers = new ToyAnswers();
        final Runnable look = this::look;
        /** The names of the commands it takes. */
        Set<String> can = Collections.emptySet();
        private final long giveUpAt = SystemClock.elapsedRealtime() + CONNECT_MS;
        private boolean ready = false;
        private boolean discovered = false;
        private long connectedAt = 0;
        private boolean seenUp = false;
        private int seenDown = 0;

        Line(String id) { this.id = id; }

        private boolean isCurrent() { return lines.get(id) == this; }

        /** Listeners are set for each toy. Should one hear another toy's answer anyway, it may not pass for this one's. */
        private boolean isFor(String toy) { return isCurrent() && (toy == null || toy.equals(id) || !lines.containsKey(toy)); }

        void connect() {
            if (!isCurrent()) return;
            try {
                sdk.connectToy(id, this);
            } catch (RuntimeException refused) {
                Log.e(TAG, "The toy SDK would not connect: " + refused.getClass().getSimpleName());
                over("connect");
                return;
            }
            main.postDelayed(look, LOOK_MS);
        }

        @Override public void onConnect(String toy, String status) {
            main.post(() -> {
                if (!isCurrent() || status == null) return;
                if (status.equals(LovenseToy.SERVICE_DISCOVERED)) {
                    discovered = true;
                    if (connectedAt == 0) connectedAt = SystemClock.elapsedRealtime();
                } else if (status.equals(LovenseToy.STATE_CONNECTED)) {
                    if (connectedAt == 0) connectedAt = SystemClock.elapsedRealtime();
                } else if (status.equals(LovenseToy.STATE_FAILED)) {
                    over("connect");
                }
            });
        }

        @Override public void onError(LovenseError error) {
            main.post(() -> { if (isCurrent()) over("connect" + code(error)); });
        }

        /** Twice a second while there is a line: is the toy usable yet, and is it still there? */
        private void look() {
            if (!isCurrent()) return;
            long now = SystemClock.elapsedRealtime();
            if (ready) {
                if (sdk.isConnected(id)) {
                    seenUp = true;
                    seenDown = 0;
                } else if (seenUp && ++seenDown >= 2) {
                    over(null);
                    return;
                }
            } else {
                // Already connected, or the SDK never said so.
                if (connectedAt == 0 && sdk.isConnected(id)) connectedAt = now;
                if (connectedAt > 0 && (discovered || now - connectedAt >= DISCOVER_MS)) {
                    List<CommandType> takes = sdk.getSupportedCommands(id);
                    if (takes != null && !takes.isEmpty()) {
                        can = new HashSet<>();
                        for (CommandType one : new ArrayList<>(takes)) if (one != null) can.add(one.name());
                        if (ToyModel.parts(can).isEmpty()) { over("not-supported"); return; }
                        ready = true;
                        listen();
                        listener.onLink(id, Link.READY, null);
                    }
                }
                if (!ready && now >= giveUpAt) { over("connect"); return; }
            }
            if (isCurrent()) main.postDelayed(look, LOOK_MS);
        }

        /** The link is gone, or never came. */
        private void over(String problem) {
            drop(id);
            if (!ready) sdk.disconnect(id);
            listener.onLink(id, ready ? Link.LOST : Link.FAILED, ready ? null : problem);
        }

        /**
         * New listeners for every link, and those of an earlier link are ignored:
         * the README does not say whether the SDK keeps, replaces or drops them, and
         * an answer that arrives twice could pass for STOP's.
         */
        private void listen() {
            sdk.addListener(id, (OnCommandSuccessListener) toy -> main.post(() -> {
                if (isFor(toy) && answers.counts(SystemClock.elapsedRealtime())) listener.onAnswered(id);
            }));
            // A command that failed is simply not answered, and STOP goes out again.
            sdk.addListener(id, (OnCommandErrorListener) toy -> Log.w(TAG, "The toy refused a command"));
            sdk.addListener(id, new OnSendCommandErrorListener() {
                @Override public void sendCommandError(String toy, LovenseError error) {
                    Log.w(TAG, "A command was not sent" + code(error));
                }
            });
            sdk.addListener(id, (OnCallBackBatteryV2Listener) (toy, percent, working) -> main.post(() -> {
                if (isFor(toy)) listener.onBattery(id, percent, working);
            }));
            sdk.addListener(id, (OnCallBackGetAutoSwitchListener) (toy, autoStop, lastLevel) -> main.post(() -> {
                if (isFor(toy)) listener.onSafety(id, autoStop == 1, lastLevel == 1);
            }));
        }
    }

    /** Only the number: their words could repeat something private. */
    private static String code(LovenseError error) { return error == null ? "" : ":" + error.getCode(); }

    // ── Commands ────────────────────────────────────────────────────────

    @Override
    public int set(String id, ToyPart part, int step) {
        Line line = lines.get(id);
        if (line == null) return 0;
        sdk.sendCommand(id, CommandType.valueOf(ToyModel.command(part, line.can)), step);
        return 1;
    }

    @Override
    public int off(String id, ToyPart part) { return set(id, part, ToyModel.off(part)); }

    @Override
    public void askBattery(String id) {
        Line line = lines.get(id);
        if (line == null) return;
        line.answers.asked(SystemClock.elapsedRealtime());
        sdk.sendCommand(id, CommandType.GET_BATTERY);
    }

    @Override
    public void setSafety(String id) {
        Line line = lines.get(id);
        // The Solace Pro has no such setting.
        if (line == null || !line.can.contains("SET_AUTO_SWITCH")) return;
        long now = SystemClock.elapsedRealtime();
        line.answers.asked(now);
        // [autoStop, reconnectToLastLevel]
        sdk.sendCommand(id, CommandType.SET_AUTO_SWITCH, new int[] { 1, 0 });
        line.answers.asked(now);
        sdk.sendCommand(id, CommandType.GET_AUTO_SWITCH);
    }
}
