// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * STOP's pill, the same one inside the app and over other apps: a small line
 * that follows the level, who is playing, and STOP. The pill is moved by its
 * body. STOP is no handle: it stops the moment a finger lands on it.
 */
@SuppressLint("ViewConstructor")
final class ToyPillView extends LinearLayout {
    interface Owner {
        void pressedStop();
        void movedBy(int dx, int dy);
        void letGo();
    }

    private final Wisp wisp;
    private final TextView line;
    private final TextView stop;
    private ToyLook look;
    private boolean saysOff = false;
    private long offSince = 0;

    @SuppressLint("ClickableViewAccessibility")
    ToyPillView(Context context, Owner owner) {
        super(context);
        setOrientation(HORIZONTAL);
        setGravity(Gravity.CENTER_VERTICAL);
        setPadding(dp(14), dp(5), dp(5), dp(5));
        setElevation(dp(8));

        wisp = new Wisp(context);
        addView(wisp, new LayoutParams(dp(34), dp(28)));

        line = new TextView(context);
        line.setTextSize(13);
        line.setMaxLines(2);
        line.setMaxWidth(dp(150));
        line.setEllipsize(TextUtils.TruncateAt.END);
        LayoutParams words = new LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        words.setMarginStart(dp(8));
        words.setMarginEnd(dp(12));
        addView(line, words);

        stop = new TextView(context);
        stop.setTextColor(ToyLook.STOP_INK);
        stop.setTextSize(15);
        stop.setTypeface(Typeface.DEFAULT_BOLD);
        stop.setLetterSpacing(0.06f);
        stop.setGravity(Gravity.CENTER);
        stop.setPadding(dp(16), 0, dp(16), 0);
        stop.setMinWidth(dp(76));
        GradientDrawable red = new GradientDrawable();
        red.setCornerRadius(dp(24));
        red.setColor(ToyLook.STOP_RED);
        stop.setBackground(red);
        stop.setClickable(true);
        stop.setFocusable(true);
        // A screen reader clicks; a finger is heard as it lands, whatever it does next.
        stop.setOnClickListener(v -> owner.pressedStop());
        stop.setOnTouchListener((v, event) -> {
            int what = event.getActionMasked();
            if (what == MotionEvent.ACTION_DOWN) {
                v.setAlpha(0.7f);
                if (!saysOff) owner.pressedStop();
            } else if (what == MotionEvent.ACTION_UP && saysOff) {
                // This one is an answer, not an alarm. A hand still hitting STOP must not give it.
                v.setAlpha(1);
                if (SystemClock.uptimeMillis() - offSince > 1_500) owner.pressedStop();
            } else if (what == MotionEvent.ACTION_UP || what == MotionEvent.ACTION_CANCEL) {
                v.setAlpha(1);
            }
            return true;
        });
        addView(stop, new LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(48)));

        setOnTouchListener(new Mover(ViewConfiguration.get(context).getScaledTouchSlop(), owner));
        setContentDescription("Drag to move");
        wear(ToyLook.kept(ToyHub.get(context).store()));
    }

    void wear(ToyLook next) {
        if (look != null && look.surface == next.surface && look.ink == next.ink && look.accent == next.accent) return;
        look = next;
        GradientDrawable body = new GradientDrawable();
        body.setCornerRadius(dp(29));
        body.setColor(look.surface);
        body.setStroke(Math.max(1, dp(1)), (look.accent & 0x00FFFFFF) | 0x73000000);
        setBackground(body);
        line.setTextColor(look.ink);
        wisp.wear(look.accent);
    }

    void show(ToyGuard guard, String words) {
        if (!TextUtils.equals(line.getText(), words)) line.setText(words);
        line.setVisibility(words.isEmpty() ? GONE : VISIBLE);
        // Out of reach there is nothing left to send. She says when it is off.
        boolean byHand = guard.onlyOutOfReach();
        String button = byHand ? "It's off" : "STOP";
        if (!TextUtils.equals(stop.getText(), button)) {
            stop.setText(button);
            saysOff = byHand;
            offSince = SystemClock.uptimeMillis();
            stop.setContentDescription(byHand ? "The toy is off" : "Stop the toys and take control back");
        }
        wisp.level(guard.level() / (float) ToyLimits.TOP_LEVEL);
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private static final class Mover implements OnTouchListener {
        private final int slop;
        private final Owner owner;
        private float lastX, lastY;
        private boolean moving;

        Mover(int slop, Owner owner) { this.slop = slop; this.owner = owner; }

        @SuppressLint("ClickableViewAccessibility")
        @Override public boolean onTouch(View view, MotionEvent event) {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    lastX = event.getRawX();
                    lastY = event.getRawY();
                    moving = false;
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    float dx = event.getRawX() - lastX, dy = event.getRawY() - lastY;
                    if (!moving && Math.hypot(dx, dy) < slop) return true;
                    moving = true;
                    int byX = Math.round(dx), byY = Math.round(dy);
                    lastX += byX;
                    lastY += byY;
                    owner.movedBy(byX, byY);
                    return true;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    if (moving) owner.letGo();
                    return true;
                default:
                    return true;
            }
        }
    }

    /** The last few levels as one stroke. It only moves when the toy does. */
    private static final class Wisp extends View {
        private static final int KEPT = 12;
        private final float[] past = new float[KEPT];
        private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint tip = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();

        Wisp(Context context) {
            super(context);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeCap(Paint.Cap.ROUND);
            stroke.setStrokeJoin(Paint.Join.ROUND);
            stroke.setStrokeWidth(2 * getResources().getDisplayMetrics().density);
        }

        void wear(int accent) {
            stroke.setColor(accent);
            tip.setColor(accent);
            invalidate();
        }

        void level(float now) {
            if (past[KEPT - 1] == now && past[0] == now) return;
            System.arraycopy(past, 1, past, 0, KEPT - 1);
            past[KEPT - 1] = now;
            invalidate();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float dot = 3 * getResources().getDisplayMetrics().density;
            float wide = getWidth() - 2 * dot, high = getHeight() - 2 * dot;
            path.rewind();
            for (int i = 0; i < KEPT; i++) {
                float x = dot + wide * i / (KEPT - 1), y = dot + high * (1 - past[i]);
                if (i == 0) path.moveTo(x, y);
                else {
                    float before = dot + wide * (i - 1) / (KEPT - 1), y0 = dot + high * (1 - past[i - 1]);
                    path.cubicTo((before + x) / 2, y0, (before + x) / 2, y, x, y);
                }
            }
            canvas.drawPath(path, stroke);
            canvas.drawCircle(dot + wide, dot + high * (1 - past[KEPT - 1]), dot, tip);
        }
    }
}
