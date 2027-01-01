// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * What the Toys page may ask for. The page comes from the house, so it is never
 * trusted with a limit: turning control on and raising a limit each open an
 * Android prompt that only a finger on this phone can answer. Lowering a limit
 * and stopping need no prompt.
 *
 * A companion's command comes through here too, passed on by the page. It names
 * the control she gave and the moment it goes stale, and ToyGuard checks both.
 */
@CapacitorPlugin(
    name = "BytelightToys",
    permissions = {
        @Permission(alias = ToysPlugin.NEARBY, strings = {
            Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = ToysPlugin.OLD_NEARBY, strings = { Manifest.permission.ACCESS_FINE_LOCATION }),
        @Permission(alias = ToysPlugin.NOTICES, strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class ToysPlugin extends Plugin implements ToyHub.Watcher {
    private static final String TAG = "BytelightToys";
    static final String NEARBY = "nearby";
    /** Before Android 12, looking for Bluetooth devices needed location. */
    static final String OLD_NEARBY = "oldNearby";
    static final String NOTICES = "notices";

    private AlertDialog prompt;
    private boolean starting = false;
    private String setupProblem = null;

    @Override
    public void load() {
        onMain(() -> hub().watch(this));
    }

    @Override
    protected void handleOnDestroy() {
        hub().unwatch(this);
        if (prompt != null) prompt.dismiss();
    }

    private ToyHub hub() { return ToyHub.get(getContext()); }

    private void onMain(Runnable work) { getBridge().executeOnMainThread(work); }

    // ── Reading ─────────────────────────────────────────────────────────

    @PluginMethod
    public void getState(PluginCall call) {
        onMain(() -> call.resolve(state()));
    }

    @Override
    public void onToysChanged() {
        notifyListeners("state", state());
    }

    private JSObject state() {
        try {
            JSObject out = JSObject.fromJSONObject(hub().state());
            out.put("setupProblem", setupProblem == null ? JSONObject.NULL : setupProblem);
            out.put("starting", starting);
            out.put("nearby", nearbyAllowed());
            return out;
        } catch (JSONException impossible) {
            Log.e(TAG, "Could not describe the toys", impossible);
            return new JSObject();
        }
    }

    // ── Setting up ──────────────────────────────────────────────────────

    private String nearbyAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? NEARBY : OLD_NEARBY;
    }

    private boolean nearbyAllowed() {
        return getPermissionState(nearbyAlias()) == PermissionState.GRANTED;
    }

    /**
     * The house answered, or she opened the Toys page. If a toy was connected
     * here before, everything it needs starts by itself. Never asks her anything.
     * With `again` she takes back an earlier Disconnect.
     */
    @PluginMethod
    public void wake(PluginCall call) {
        onMain(() -> {
            if (call.getBoolean("again", false)) hub().takeBack();
            if (!hub().hasSdk() || !hub().knowsAToy() || !nearbyAllowed()) { call.resolve(state()); return; }
            if (hub().isStarted()) { hub().wake(); call.resolve(state()); return; }
            fetchAndStart(call);
        });
    }

    /** Asks for the permissions, then fetches the token from the house and starts the SDK. */
    @PluginMethod
    public void setUp(PluginCall call) {
        if (!hub().hasSdk()) { call.resolve(state()); return; }
        if (!nearbyAllowed()) { requestPermissionForAlias(nearbyAlias(), call, "nearbyAnswered"); return; }
        askForNotices(call);
    }

    @PermissionCallback
    private void nearbyAnswered(PluginCall call) {
        if (!nearbyAllowed()) {
            setupProblem = "nearby";
            onMain(() -> { onToysChanged(); call.resolve(state()); });
            return;
        }
        askForNotices(call);
    }

    private void askForNotices(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState(NOTICES) != PermissionState.GRANTED) {
            requestPermissionForAlias(NOTICES, call, "noticesAnswered");
            return;
        }
        fetchAndStart(call);
    }

    /** Fine either way: without notices the toy simply stops when the phone locks. */
    @PermissionCallback
    private void noticesAnswered(PluginCall call) { fetchAndStart(call); }

    private void fetchAndStart(PluginCall call) {
        onMain(() -> {
            if (hub().isStarted() || starting) { call.resolve(state()); return; }
            String house = getBridge().getServerUrl();
            if (house == null) {
                setupProblem = "house";
                onToysChanged();
                call.resolve(state());
                return;
            }
            starting = true;
            setupProblem = null;
            onToysChanged();
            new Thread(() -> {
                ToyToken.Result got = ToyToken.fetch(house);
                onMain(() -> {
                    starting = false;
                    setupProblem = got.problem;
                    if (got.token != null) hub().start(got.token);
                    // The very first time there is no toy to call back, so show what is near.
                    if (hub().isStarted() && !hub().knowsAToy()) hub().search();
                    onToysChanged();
                    call.resolve(state());
                });
            }, "toy-token").start();
        });
    }

    @PluginMethod
    public void search(PluginCall call) {
        onMain(() -> { if (nearbyAllowed()) hub().search(); call.resolve(state()); });
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String id = call.getString("id");
        if (id == null) { call.reject("Which toy?"); return; }
        onMain(() -> { hub().connect(id); call.resolve(state()); });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        onMain(() -> { hub().disconnect(call.getString("id")); call.resolve(state()); });
    }

    /** Disconnect, and stop calling it back by itself. Without an id, all of them. */
    @PluginMethod
    public void forget(PluginCall call) {
        onMain(() -> { hub().forget(call.getString("id")); call.resolve(state()); });
    }

    @PluginMethod
    public void askBattery(PluginCall call) {
        onMain(() -> { hub().askBattery(); call.resolve(state()); });
    }

    // ── Control ─────────────────────────────────────────────────────────

    /** For a companion when the page names one, else for the owner alone. The tap on this prompt is the consent. */
    @PluginMethod
    public void turnOn(PluginCall call) {
        String companionId = call.getString("companionId");
        String house = call.getString("house");
        String name = shortName(call.getString("name"));
        if (companionId != null && (house == null || name == null)) { call.reject("Who is it for?"); return; }
        onMain(() -> {
            ToyLimits limits = hub().limits();
            if (!hub().guard().canOpen()) { call.resolve(said(false)); return; }
            ask(
                companionId == null ? "Turn control on?" : "Give " + name + " control?",
                (hub().names().isEmpty() ? "" : ToyWords.list(hub().names()) + ". A toy you connect later joins in.\n\n")
                    + (companionId == null ? "" : name + " may play at any time, also when you haven't just written. The commands are generated by AI.\n\n")
                    + "Until you take it back, up to " + limits.level + " of " + ToyLimits.TOP_LEVEL
                    + ", " + seconds(limits.commandSeconds) + " at a time" + (companionId == null ? "" : ", and longer while you write") + ". STOP takes it back.",
                companionId == null ? "Turn on" : "Give control",
                () -> { hub().open(companionId, companionId == null ? null : name, companionId == null ? null : house); call.resolve(said(true)); },
                () -> call.resolve(said(false))
            );
        });
    }

    /** Whether she said yes. Control itself opens a moment later, once STOP's notice is up. */
    private JSObject said(boolean yes) {
        JSObject out = state();
        out.put("said", yes);
        return out;
    }

    @PluginMethod
    public void vibrate(PluginCall call) {
        Integer level = call.getInt("level");
        Integer seconds = call.getInt("seconds");
        if (level == null || seconds == null) { call.reject("A command needs a strength and a time."); return; }
        onMain(() -> {
            ToyGuard.Answer answer = hub().command(level, seconds * 1000L, target(call));
            JSObject out = new JSObject();
            out.put("sent", answer.sent());
            out.put("refused", answer.sent() ? JSONObject.NULL
                : answer.refusal.name().toLowerCase(java.util.Locale.ROOT));
            out.put("level", answer.level);
            out.put("ms", answer.ms);
            out.put("lowered", answer.lowered);
            out.put("shortened", answer.shortened);
            call.resolve(out);
        });
    }

    /**
     * A companion's command, from the house. Answers once: when the toy's side
     * answered, when it is clear that it won't, or at once with why not.
     */
    @PluginMethod
    public void run(PluginCall call) {
        boolean whole = call.getData().has("phases");
        String grant = call.getString("grant");
        int level = call.getInt("level", 0);
        int seconds = call.getInt("seconds", 0);
        // Not getLong: it only takes numbers too big for an int.
        long before = call.getData().optLong("before", 0);
        onMain(() -> {
            ToyGuard.Answer[] sent = new ToyGuard.Answer[1];
            String by = hub().guard().grant() == null ? null : hub().guard().grant().name;
            ToyGuard.Answer answer = hub().run(grant, before, whole ? readPlay(call, by) : ToyPlay.steady(level, seconds * 1000L, by == null ? "" : by),
                target(call), told(call, sent));
            sent[0] = answer;
            if (!answer.sent()) call.resolve(result(word(answer.refusal), answer));
        });
    }

    /** She sent him something new, so what he plays may go on. Nothing to answer. */
    @PluginMethod
    public void renew(PluginCall call) {
        String grant = call.getString("grant");
        long before = call.getData().optLong("before", 0);
        onMain(() -> { hub().renew(grant, before); call.resolve(); });
    }

    /** One of her own patterns, by her own finger. */
    @PluginMethod
    public void play(PluginCall call) {
        onMain(() -> {
            ToyGuard.Answer answer = hub().play(readPlay(call, null), target(call));
            call.resolve(result(answer.sent() ? "sent" : word(answer.refusal), answer));
        });
    }

    /** Null when it makes no sense; ToyGuard refuses that. */
    private static ToyPlay readPlay(PluginCall call, String by) {
        JSONArray list = call.getData().optJSONArray("phases");
        if (list == null) return null;
        List<ToyPlay.Phase> phases = new ArrayList<>();
        for (int i = 0; i < Math.min(list.length(), ToyPlay.MOST_PHASES + 1); i++) {
            JSONObject phase = list.optJSONObject(i);
            if (phase == null) return null;
            phases.add(ToyPlay.Phase.of(phase.optString("move"), phase.optDouble("seconds"), phase.optDouble("from", 0),
                phase.optDouble("to"), phase.optDouble("beat", 0)));
        }
        return ToyPlay.of(phases, call.getInt("repeat", 0), shortName(call.getString("title")), by);
    }

    /** The house's colors, for STOP's pill. */
    @PluginMethod
    public void setLook(PluginCall call) {
        onMain(() -> {
            hub().wear(call.getString("surface"), call.getString("ink"), call.getString("accent"));
            call.resolve();
        });
    }

    /** Off, with control left as it is: a companion's own stop. */
    @PluginMethod
    public void quiet(PluginCall call) {
        onMain(() -> hub().quiet(call.getString("toy"), told(call, new ToyGuard.Answer[1])));
    }

    /** STOP pressed on another screen. Answers what came of it. */
    @PluginMethod
    public void stopFromHouse(PluginCall call) {
        onMain(() -> hub().stop("house", told(call, new ToyGuard.Answer[1])));
    }

    /** Which toy by its name and which part. A part that doesn't exist fits no toy, so that is refused. */
    private static ToyGuard.Target target(PluginCall call) {
        String toy = call.getString("toy"), part = call.getString("part");
        ToyPart known = part == null ? null : ToyPart.of(part);
        return part != null && known == null ? new ToyGuard.Target("", null) : new ToyGuard.Target(toy, known);
    }

    /** Resolves the call with what came of it, and the names of the toys it didn't land on. */
    private static ToyGuard.Heard told(PluginCall call, ToyGuard.Answer[] sent) {
        return new ToyGuard.Heard() {
            @Override public void heard(ToyGuard.Outcome outcome) { heard(outcome, new ArrayList<>()); }
            @Override public void heard(ToyGuard.Outcome outcome, List<String> missed) {
                JSObject out = result(word(outcome), sent[0]);
                out.put("missed", new JSONArray(missed));
                call.resolve(out);
            }
        };
    }

    private static String word(Enum<?> value) { return value.name().toLowerCase(java.util.Locale.ROOT); }

    private static JSObject result(String word, ToyGuard.Answer answer) {
        JSObject out = new JSObject();
        out.put("result", word);
        out.put("level", answer == null ? 0 : answer.level);
        out.put("ms", answer == null ? 0 : answer.ms);
        out.put("lowered", answer != null && answer.lowered);
        out.put("shortened", answer != null && answer.shortened);
        return out;
    }

    @PluginMethod
    public void stop(PluginCall call) {
        onMain(() -> { hub().stop("owner"); call.resolve(state()); });
    }

    // ── Limits ──────────────────────────────────────────────────────────

    @PluginMethod
    public void setLimits(PluginCall call) {
        onMain(() -> {
            ToyLimits now = hub().limits();
            ToyLimits next = ToyLimits.of(
                call.getInt("level", now.level),
                call.getInt("commandSeconds", now.commandSeconds)
            );
            if (!next.raises(now)) {
                hub().setLimits(next);
                call.resolve(state());
                return;
            }
            ask(
                "Raise the limits?",
                "Strength: " + now.level + " to " + next.level + " of " + ToyLimits.TOP_LEVEL
                    + "\nAt a time: " + seconds(now.commandSeconds) + " to " + seconds(next.commandSeconds),
                "Raise",
                () -> { hub().setLimits(next); call.resolve(state()); },
                () -> call.resolve(state())
            );
        });
    }

    // ── Away from the app ───────────────────────────────────────────────

    @PluginMethod
    public void testLockScreen(PluginCall call) {
        onMain(() -> {
            if (nearbyAllowed() && hub().hasSdk()) hub().beginLockTest();
            call.resolve(state());
        });
    }

    @PluginMethod
    public void cancelLockTest(PluginCall call) {
        onMain(() -> { hub().endLockTest(); call.resolve(state()); });
    }

    @PluginMethod
    public void allowFloating(PluginCall call) {
        openSettings(call, Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        openSettings(call, Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
    }

    private void openSettings(PluginCall call, String page) {
        try {
            getActivity().startActivity(new Intent(page, Uri.parse("package:" + getContext().getPackageName())));
            call.resolve();
        } catch (RuntimeException hidden) {
            call.reject("Your phone would not open that settings page.");
        }
    }

    // ── The prompt ──────────────────────────────────────────────────────

    private void ask(String title, String words, String yes, Runnable onYes, Runnable onNo) {
        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || (prompt != null && prompt.isShowing())) {
            onNo.run();
            return;
        }
        boolean[] said = { false };
        prompt = new AlertDialog.Builder(activity)
            .setTitle(title)
            .setMessage(words)
            .setPositiveButton(yes, (d, which) -> { said[0] = true; onYes.run(); })
            .setNegativeButton("Not now", null)
            .setOnDismissListener(d -> { if (!said[0]) onNo.run(); })
            .show();
    }

    /** The page chose it, so it gets one short line of the prompt and no more. */
    private static String shortName(String name) {
        if (name == null) return null;
        String line = name.replaceAll("\\s+", " ").trim();
        return line.isEmpty() ? null : line.substring(0, Math.min(line.length(), 40));
    }

    private static String seconds(int n) { return n >= 60 && n % 60 == 0 ? minutes(n / 60) : n + (n == 1 ? " second" : " seconds"); }
    private static String minutes(int n) { return n + (n == 1 ? " minute" : " minutes"); }
}
