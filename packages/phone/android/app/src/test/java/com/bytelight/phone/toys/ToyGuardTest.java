// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Before;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/** The rules against a pretend toy and a pretend clock. Nothing here needs a phone. */
public class ToyGuardTest {
    /** Answers each command after a delay, or never, like a toy on a Bluetooth link. */
    private static final class PretendToy implements ToyGuard.Port {
        final List<Integer> heard = new ArrayList<>();
        final Time time;
        ToyGuard guard;
        /** Commands one zero() writes: vibrate 0 and pattern 0. */
        int zeroWrites = 2;
        long answersAfter = 50;
        boolean silent = false;
        /** The toy does it, but its answer never arrives. */
        boolean loseNext = false;
        /** What it is really doing. */
        int level = 0;

        PretendToy(Time time) { this.time = time; }

        @Override public int set(ToyPart part, int next) { hear(next); return 1; }
        @Override public int off(ToyPart part) {
            for (int i = 0; i < zeroWrites; i++) hear(0);
            return zeroWrites;
        }

        private void hear(int next) {
            heard.add(next);
            if (silent) return;
            if (loseNext) { loseNext = false; time.after(answersAfter, () -> level = next); return; }
            time.after(answersAfter, () -> { level = next; guard.answered("a"); });
        }
    }

    private static final class Time implements ToyGuard.Clock, ToyGuard.Timers {
        private static final class Job { long at; long order; Runnable work; }
        private final List<Job> jobs = new ArrayList<>();
        private long now = 1_000_000;
        private long order = 0;

        @Override public long now() { return now; }
        @Override public Object after(long ms, Runnable work) {
            Job job = new Job();
            job.at = now + ms;
            job.order = order++;
            job.work = work;
            jobs.add(job);
            return job;
        }
        @Override public void cancel(Object timer) { jobs.remove(timer); }

        void pass(long ms) {
            long until = now + ms;
            while (true) {
                Job next = null;
                for (Job job : jobs) {
                    if (job.at > until) continue;
                    if (next == null || job.at < next.at || (job.at == next.at && job.order < next.order)) next = job;
                }
                if (next == null) break;
                jobs.remove(next);
                now = Math.max(now, next.at);
                next.work.run();
            }
            now = until;
        }
    }

    /** Control she keeps to herself, and control she gave away. */
    private static final ToyGuard.Grant HERS = new ToyGuard.Grant("hers", null, null, null);
    private static final ToyGuard.Grant GIVEN = new ToyGuard.Grant("given", "teacup", "Teacup", "house-1");

    private Time time;
    private PretendToy toy;
    private ToyGuard guard;

    @Before
    public void aFreshToy() {
        time = new Time();
        toy = new PretendToy(time);
        guard = new ToyGuard(time, time, ToyLimits.of(8, 30), () -> {});
        toy.guard = guard;
    }

    private void connect() { guard.linked("a", "Lush", List.of(ToyPart.VIBRATE), toy); }

    private void connectedAndOpen() {
        connect();
        time.pass(1_000);
        assertTrue(guard.open(HERS));
        toy.heard.clear();
    }

    @Test
    public void nothingRunsWithoutAToyOrBeforeSheTurnsControlOn() {
        assertEquals(ToyGuard.Refusal.NO_TOY, guard.command(5, 1_000).refusal);
        assertFalse(guard.open(HERS));
        connect();
        time.pass(1_000);
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, guard.command(5, 1_000).refusal);
        assertEquals(0, toy.level);
    }

    @Test
    public void aToyThatConnectsIsToldZeroFirst() {
        connect();
        assertEquals(0, (int) toy.heard.get(0));
        assertFalse("not open until zero has landed", guard.canOpen());
        time.pass(1_000);
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
        assertTrue(guard.canOpen());
    }

    @Test
    public void strengthAndTimeAreCutToHerLimits() {
        connectedAndOpen();
        ToyGuard.Answer answer = guard.command(20, 600_000);
        assertTrue(answer.sent());
        assertEquals(8, answer.level);
        assertEquals(30_000, answer.ms);
        assertTrue(answer.lowered);
        assertTrue(answer.shortened);
        time.pass(400);
        assertEquals(8, toy.level);
    }

    @Test
    public void nonsenseIsRefused() {
        connectedAndOpen();
        assertEquals(ToyGuard.Refusal.BAD_LEVEL, guard.command(-1, 1_000).refusal);
        assertEquals(ToyGuard.Refusal.BAD_LEVEL, guard.command(21, 1_000).refusal);
        assertEquals(ToyGuard.Refusal.BAD_LEVEL, guard.command(5, -1).refusal);
        assertTrue(toy.heard.isEmpty());
    }

    @Test
    public void everyCommandEndsByItself() {
        connectedAndOpen();
        guard.command(5, 10_000);
        time.pass(9_900);
        assertEquals(5, toy.level);
        time.pass(300);
        assertEquals(0, toy.level);
        assertEquals(0, guard.level());
        assertTrue("control is still on after a command ends", guard.isOpen());
    }

    @Test
    public void aNewCommandGetsItsOwnEnd() {
        connectedAndOpen();
        guard.command(5, 10_000);
        time.pass(8_000);
        guard.command(6, 10_000);
        time.pass(8_000);
        assertEquals("the first end time must not cut the second", 6, toy.level);
        time.pass(2_200);
        assertEquals(0, toy.level);
    }

    @Test
    public void controlStaysUntilSheTakesItBackButNothingPlaysOn() {
        connectedAndOpen();
        guard.command(5, 30_000);
        time.pass(30_500);
        assertEquals("every play still has its end", 0, toy.level);
        toy.heard.clear();
        time.pass(3L * 24 * 3_600_000);
        assertTrue("days later it is still on", guard.isOpen());
        assertTrue("and nothing moved in all that time", toy.heard.isEmpty());
        assertTrue(guard.active());
        assertTrue(guard.command(5, 30_000).sent());
        time.pass(1_000);
        guard.stop("owner");
        time.pass(1_000);
        assertEquals(0, toy.level);
        assertFalse(guard.isOpen());
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, guard.command(5, 1_000).refusal);
    }

    @Test
    public void stopTakesControlBackAndIsOnlyConfirmedByAnAnswer() {
        connectedAndOpen();
        guard.command(8, 30_000);
        time.pass(1_000);
        guard.stop("owner");
        assertEquals(ToyGuard.Stop.SENDING, guard.stopState());
        assertFalse(guard.isOpen());
        assertEquals(ToyGuard.Refusal.STOPPING, guard.command(8, 1_000).refusal);
        time.pass(60);
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
        assertEquals(0, toy.level);
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, guard.command(8, 1_000).refusal);
        assertFalse(guard.active());
    }

    @Test
    public void anAnswerToAnEarlierCommandDoesNotPassForStop() {
        // Answers are handed over by hand here, one at a time.
        toy.silent = true;
        connect();
        guard.answered("a");
        assertEquals("one of two zero commands answered is not a stop", ToyGuard.Stop.SENDING, guard.stopState());
        guard.answered("a");
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
        assertTrue(guard.open(HERS));
        guard.command(8, 30_000);
        time.pass(200);
        guard.stop("owner");
        guard.answered("a");
        guard.answered("a");
        assertEquals("the command's own answer was counted as the stop's", ToyGuard.Stop.SENDING, guard.stopState());
        guard.answered("a");
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void stopKeepsTryingAndSaysSoWhenNothingAnswers() {
        connectedAndOpen();
        guard.command(8, 30_000);
        time.pass(1_000);
        toy.silent = true;
        toy.heard.clear();
        guard.stop("owner");
        time.pass(4_000);
        assertEquals(ToyGuard.Stop.SENDING, guard.stopState());
        assertTrue("zero goes out again and again", toy.heard.size() >= 16);
        time.pass(2_000);
        assertEquals(ToyGuard.Stop.UNCONFIRMED, guard.stopState());
        assertTrue("STOP stays on screen", guard.active());
        assertFalse("nothing new may start", guard.canOpen());
        toy.silent = false;
        time.pass(2_500);
        assertEquals("it never gives up while the toy is linked", ToyGuard.Stop.CONFIRMED, guard.stopState());
        assertEquals(0, toy.level);
    }

    @Test
    public void anEndTimeNobodyAnswersIsTreatedLikeAStop() {
        connectedAndOpen();
        guard.command(5, 1_000);
        time.pass(500);
        toy.silent = true;
        time.pass(7_000);
        assertEquals(ToyGuard.Stop.UNCONFIRMED, guard.stopState());
        assertFalse(guard.isOpen());
    }

    @Test
    public void oneLostAnswerDoesNotBlockStopForever() {
        connectedAndOpen();
        toy.silent = true;
        guard.command(5, 30_000);
        toy.silent = false;
        guard.stop("owner");
        time.pass(1_000);
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void aLostLinkNeverReadsAsStopped() {
        connectedAndOpen();
        guard.command(5, 30_000);
        time.pass(1_000);
        guard.lost("a");
        assertFalse(guard.isOpen());
        assertTrue(guard.mayBeRunningUnlinked());
        assertEquals(ToyGuard.Stop.UNREACHABLE, guard.stopState());
        assertTrue(guard.active());
        guard.stop("owner");
        assertTrue("STOP with no link does not claim it worked", guard.mayBeRunningUnlinked());
        connect();
        time.pass(200);
        assertEquals("back in reach, it is told zero", 0, toy.level);
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
        assertFalse("and control stays off", guard.isOpen());
    }

    @Test
    public void aLinkLostWhileIdleIsNoAlarm() {
        connect();
        time.pass(1_000);
        guard.lost("a");
        assertFalse(guard.active());
        assertEquals(ToyGuard.Stop.NONE, guard.stopState());
    }

    @Test
    public void lowerLimitsApplyToWhatIsAlreadyRunning() {
        connectedAndOpen();
        guard.command(8, 30_000);
        time.pass(1_000);
        guard.setLimits(ToyLimits.of(3, 5));
        time.pass(300);
        assertEquals(3, toy.level);
        time.pass(5_200);
        assertEquals(0, toy.level);
    }

    @Test
    public void lowerLimitsNeverRestartAToyThatIsStopping() {
        connectedAndOpen();
        guard.command(8, 30_000);
        time.pass(1_000);
        toy.answersAfter = 300;
        guard.command(0, 0);
        toy.heard.clear();
        guard.setLimits(ToyLimits.of(3, 5));
        time.pass(2_000);
        for (int level : toy.heard) assertEquals(0, level);
        assertEquals(0, toy.level);
    }

    @Test
    public void higherLimitsDoNotChangeWhatIsRunning() {
        connectedAndOpen();
        guard.command(20, 30_000);
        time.pass(400);
        guard.setLimits(ToyLimits.of(20, 120));
        time.pass(100);
        assertEquals(8, toy.level);
        time.pass(30_000);
        assertEquals(0, toy.level);
    }

    // ── A companion's commands ──────────────────────────────────────────

    private final List<ToyGuard.Outcome> heard = new ArrayList<>();

    private void given() {
        connect();
        time.pass(1_000);
        assertTrue(guard.open(GIVEN));
        toy.heard.clear();
        heard.clear();
    }

    private ToyGuard.Answer run(String grant, int level, long ms) {
        return guard.run(grant, time.now() + 5_000, ToyPlay.steady(level, ms, "Teacup"), heard::add);
    }

    @Test
    public void aCompanionRunsInsideHerLimitsAndHearsWhenItLanded() {
        given();
        ToyGuard.Answer answer = run("given", 20, 600_000);
        assertEquals(8, answer.level);
        assertEquals(30_000, answer.ms);
        assertTrue("nothing is said before the toy's side answers", heard.isEmpty());
        time.pass(60);
        assertEquals(List.of(ToyGuard.Outcome.LANDED), heard);
        time.pass(1_500);
        assertEquals("he glides up to it", 8, toy.level);
        time.pass(30_200);
        assertEquals("the phone ends it", 0, toy.level);
        assertEquals(1, heard.size());
    }

    @Test
    public void aCompanionWithoutThisControlIsRefused() {
        connect();
        time.pass(1_000);
        assertEquals("connecting gives nobody control", ToyGuard.Refusal.CONTROL_OFF, run("given", 3, 1_000).refusal);
        guard.open(HERS);
        toy.heard.clear();
        assertEquals("hers alone", ToyGuard.Refusal.CONTROL_OFF, run("hers", 3, 1_000).refusal);
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, run(null, 3, 1_000).refusal);
        guard.open(GIVEN);
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, run("an-older-one", 3, 1_000).refusal);
        assertEquals(ToyGuard.Refusal.BAD_LEVEL, run("given", 0, 1_000).refusal);
        assertEquals(ToyGuard.Refusal.BAD_LEVEL, run("given", 21, 1_000).refusal);
        assertEquals(ToyGuard.Refusal.BAD_LEVEL, run("given", 3, 0).refusal);
        assertTrue(toy.heard.isEmpty());
        assertTrue(heard.isEmpty());
    }

    @Test
    public void aCommandThatWasOnItsWayWhenShePressedStopNeverStartsTheToy() {
        given();
        guard.stop("owner");
        time.pass(200);
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, run("given", 5, 10_000).refusal);
        guard.open(new ToyGuard.Grant("given-again", "teacup", "Teacup", "house-1"));
        assertEquals("not even once she gave control again", ToyGuard.Refusal.CONTROL_OFF, run("given", 5, 10_000).refusal);
        time.pass(1_000);
        assertEquals(0, toy.level);
    }

    @Test
    public void aCommandThatArrivesLateIsNotRun() {
        given();
        long before = time.now() + 5_000;
        time.pass(5_001);
        assertEquals(ToyGuard.Refusal.LATE, guard.run("given", before, ToyPlay.steady(5, 10_000, "Teacup"), heard::add).refusal);
        assertTrue(toy.heard.isEmpty());
    }

    @Test
    public void stopWhileACommandWaitsForItsAnswerSaysStopped() {
        given();
        toy.answersAfter = 500;
        run("given", 5, 10_000);
        guard.stop("owner", heard::add);
        assertEquals(List.of(ToyGuard.Outcome.STOPPED), heard);
        time.pass(2_000);
        assertEquals(List.of(ToyGuard.Outcome.STOPPED, ToyGuard.Outcome.LANDED), heard);
        assertEquals(0, toy.level);
        assertEquals(null, guard.grant());
    }

    @Test
    public void silenceIsNeverSaidToHaveLanded() {
        given();
        toy.silent = true;
        run("given", 5, 10_000);
        time.pass(5_050);
        assertEquals(List.of(ToyGuard.Outcome.SILENT), heard);
        guard.stop("owner", heard::add);
        time.pass(5_100);
        assertEquals(List.of(ToyGuard.Outcome.SILENT, ToyGuard.Outcome.SILENT), heard);
    }

    @Test
    public void aLinkThatDropsMidRunIsSaidAndTakesControlBack() {
        given();
        toy.answersAfter = 500;
        run("given", 5, 10_000);
        guard.lost("a");
        assertEquals(List.of(ToyGuard.Outcome.LOST), heard);
        assertEquals(null, guard.grant());
        connect();
        time.pass(1_000);
        assertEquals("back", guard.stopReason());
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, run("given", 5, 10_000).refusal);
    }

    @Test
    public void aCompanionsOwnStopLeavesControlAsItWas() {
        given();
        run("given", 5, 10_000);
        time.pass(100);
        heard.clear();
        guard.quiet(heard::add);
        time.pass(200);
        assertEquals(List.of(ToyGuard.Outcome.LANDED), heard);
        assertEquals(0, toy.level);
        assertTrue(guard.isOpen());
        assertTrue(run("given", 5, 10_000).sent());
    }

    @Test
    public void aZeroThatWasNeverWrittenCannotBeAnswered() {
        toy.silent = true;
        connect();
        guard.answered("a");
        guard.answered("a");
        assertTrue(guard.open(GIVEN));
        run("given", 5, 10_000);
        // The SDK refuses the first zero; then the command's own answer comes in.
        toy.zeroWrites = 0;
        guard.stop("owner", heard::add);
        guard.answered("a");
        assertEquals(ToyGuard.Stop.SENDING, guard.stopState());
        toy.zeroWrites = 1;
        time.pass(400);
        guard.answered("a");
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void onlyAFreshConnectionsZeroIsNoNews() {
        connect();
        assertTrue(guard.onlyGreeting());
        time.pass(1_000);
        guard.open(GIVEN);
        run("given", 5, 10_000);
        guard.lost("a");
        connect();
        assertFalse("it may have been running, so STOP shows", guard.onlyGreeting());
    }

    // ── Plays ───────────────────────────────────────────────────────────

    private static ToyPlay.Phase phase(String move, double seconds, double from, double to, double beat) {
        ToyPlay.Phase phase = ToyPlay.Phase.of(move, seconds, from, to, beat);
        assertTrue(move, phase != null);
        return phase;
    }

    private static ToyPlay play(int repeat, ToyPlay.Phase... phases) {
        return ToyPlay.of(List.of(phases), repeat, "Slow tide", "Teacup");
    }

    private static final ToyPlay TIDE = play(0, phase("wave", 12, 2, 8, 6), phase("glide", 4, 0, 5, 0), phase("pulse", 6, 1, 7, 2), phase("flutter", 5, 2, 6, 0));

    private static ToyPlay aPlay(java.util.Random dice) {
        String[] moves = { "hold", "glide", "wave", "pulse", "flutter" };
        ToyPlay.Phase[] phases = new ToyPlay.Phase[1 + dice.nextInt(4)];
        for (int i = 0; i < phases.length; i++) {
            phases[i] = phase(moves[dice.nextInt(moves.length)], 0.5 + dice.nextInt(20), dice.nextInt(21), dice.nextInt(21), 0.8 + dice.nextInt(9));
        }
        return play(dice.nextInt(4), phases);
    }

    private ToyGuard.Answer runPlay(ToyPlay play) {
        return guard.run("given", time.now() + 5_000, play, heard::add);
    }

    private void withLimits(int level, int seconds) {
        guard.setLimits(ToyLimits.of(level, seconds));
        given();
    }

    @Test
    public void aPlayMovesByItselfAndEndsAtHerLimit() {
        withLimits(8, 180);
        ToyGuard.Answer answer = runPlay(TIDE);
        assertEquals(180_000, answer.ms);
        assertFalse("going on and on is not cut short", answer.shortened);
        time.pass(300);
        assertEquals(List.of(ToyGuard.Outcome.LANDED), heard);
        time.pass(179_000);
        assertTrue("still playing, with nobody asking", guard.play() != null);
        assertTrue(new java.util.HashSet<>(toy.heard).size() >= 6);
        time.pass(1_200);
        assertEquals(0, toy.level);
        assertEquals(null, guard.play());
        assertTrue("control is still his", guard.isOpen());
    }

    @Test
    public void everySingleWriteStaysUnderHerCeiling() {
        withLimits(5, 600);
        ToyGuard.Answer answer = runPlay(play(0, phase("wave", 20, 0, 20, 3), phase("pulse", 9, 10, 20, 1), phase("flutter", 9, 0, 20, 0), phase("hold", 5, 0, 20, 0)));
        assertTrue(answer.lowered);
        assertEquals(5, answer.level);
        time.pass(120_000);
        for (int level : toy.heard) assertTrue("wrote " + level, level >= 0 && level <= 5);
        assertTrue("made smaller, not cut flat", toy.heard.contains(2) && toy.heard.contains(5));
        guard.setLimits(ToyLimits.of(2, 600));
        toy.heard.clear();
        time.pass(120_000);
        assertFalse(toy.heard.isEmpty());
        for (int level : toy.heard) assertTrue("wrote " + level + " after she lowered it", level <= 2);
    }

    @Test
    public void theToyIsNeverAskedFasterThanItAnswersOrMoreThanFiveTimesASecond() {
        withLimits(20, 600);
        toy.answersAfter = 700;
        runPlay(play(0, phase("flutter", 30, 0, 20, 0)));
        time.pass(30_000);
        assertTrue("wrote " + toy.heard.size(), toy.heard.size() <= 38);
        toy.answersAfter = 10;
        toy.heard.clear();
        time.pass(30_000);
        assertTrue("wrote " + toy.heard.size(), toy.heard.size() > 60 && toy.heard.size() <= 151);
    }

    @Test
    public void aNewPlayTakesOverFromWhereTheOldOneIs() {
        withLimits(20, 600);
        runPlay(play(0, phase("hold", 60, 0, 14, 0)));
        time.pass(5_000);
        assertEquals(14, toy.level);
        toy.heard.clear();
        runPlay(play(0, phase("hold", 60, 0, 6, 0)));
        assertEquals(ToyGuard.Outcome.LANDED, heard.get(0));
        time.pass(5_000);
        assertEquals(6, toy.level);
        int last = 14;
        for (int level : toy.heard) {
            assertTrue("it never drops to nothing in between", level >= 6);
            assertTrue("from " + last + " to " + level, level <= last && last - level <= 4);
            last = level;
        }
        assertTrue(toy.heard.size() >= 4);
    }

    @Test
    public void stopInTheMiddleOfAGlideThrowsTheWholePlayAway() {
        withLimits(20, 600);
        runPlay(play(0, phase("glide", 20, 0, 18, 0)));
        time.pass(9_050);
        assertTrue(toy.level > 4 && toy.level < 14);
        toy.heard.clear();
        guard.stop("owner");
        assertEquals(null, guard.play());
        time.pass(60_000);
        for (int level : toy.heard) assertEquals(0, level);
        assertEquals(0, toy.level);
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, runPlay(TIDE).refusal);
    }

    @Test
    public void aLostLinkEndsThePlayAndComingBackDoesNotResumeIt() {
        withLimits(8, 600);
        runPlay(TIDE);
        time.pass(5_000);
        guard.lost("a");
        assertEquals(null, guard.play());
        toy.heard.clear();
        connect();
        time.pass(60_000);
        for (int level : toy.heard) assertEquals(0, level);
    }

    @Test
    public void aStaleOrStrangePlayNeverStartsAndLeavesTheOldOneAlone() {
        withLimits(8, 600);
        runPlay(TIDE);
        time.pass(2_000);
        assertEquals(ToyGuard.Refusal.LATE, guard.run("given", time.now() - 1, TIDE, heard::add).refusal);
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, guard.run("an-older-one", time.now() + 9, TIDE, heard::add).refusal);
        assertEquals(ToyGuard.Refusal.BAD_LEVEL, guard.run("given", time.now() + 9, null, heard::add).refusal);
        assertTrue(guard.play() == TIDE);
        assertEquals(null, ToyPlay.Phase.of("sprint", 5, 0, 5, 0));
        assertEquals(null, ToyPlay.Phase.of("hold", 5, 0, 21, 0));
        assertEquals(null, ToyPlay.Phase.of("hold", Double.NaN, 0, 5, 0));
        assertEquals(null, ToyPlay.Phase.of("wave", 5, 0, 5, 0.1));
        assertEquals(null, ToyPlay.of(List.of(), 0, null, null));
        assertEquals(null, ToyPlay.of(List.of(phase("hold", 5, 0, 5, 0)), 101, null, null));
    }

    @Test
    public void herNewMessageLetsItGoOnButNeverPastStop() {
        withLimits(8, 60);
        runPlay(TIDE);
        time.pass(50_000);
        guard.renew("given", time.now() + 5_000);
        time.pass(50_000);
        assertTrue("it would have ended by now", guard.play() != null);
        guard.renew("given", time.now() + 5_000);
        time.pass(5_000);
        guard.stop("owner");
        time.pass(1_000);
        assertEquals("she took it back", null, guard.play());
        assertEquals(0, toy.level);
        assertFalse(guard.isOpen());
        guard.renew("given", time.now() + 5_000);
        time.pass(5_000);
        assertEquals("and a message starts nothing", 0, toy.level);
    }

    @Test
    public void aMessageDoesNotStretchAPlayThatWasMeantToBeShort() {
        withLimits(8, 60);
        runPlay(play(1, phase("hold", 10, 0, 5, 0)));
        time.pass(5_000);
        guard.renew("given", time.now() + 5_000);
        time.pass(5_200);
        assertEquals(0, toy.level);
        guard.command(5, 10_000);
        time.pass(5_000);
        guard.renew("given", time.now() + 5_000);
        time.pass(5_200);
        assertEquals("her own hand is not his to stretch", 0, toy.level);
    }

    @Test
    public void aToyThatStopsAnsweringEndsThePlay() {
        withLimits(8, 600);
        runPlay(TIDE);
        time.pass(5_000);
        toy.silent = true;
        time.pass(8_000);
        assertEquals(null, guard.play());
        assertFalse(guard.isOpen());
        assertEquals("no-answer", guard.stopReason());
        time.pass(5_000);
        assertEquals(ToyGuard.Stop.UNCONFIRMED, guard.stopState());
    }

    @Test
    public void oneLostAnswerDoesNotEndAPlay() {
        withLimits(8, 600);
        runPlay(TIDE);
        for (int i = 0; i < 6; i++) {
            time.pass(4_000);
            toy.loseNext = true;
        }
        time.pass(20_000);
        assertTrue("still playing", guard.play() != null);
        toy.heard.clear();
        time.pass(10_000);
        assertTrue("and moving as before, wrote " + toy.heard.size(), toy.heard.size() >= 15);
        guard.stop("owner");
        time.pass(1_000);
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
        assertEquals(0, toy.level);
    }

    @Test
    public void anAnswerThatWasGivenUpOnDoesNotPassForStop() {
        withLimits(8, 600);
        toy.silent = true;
        runPlay(play(0, phase("hold", 60, 0, 8, 0)));
        time.pass(1_500); // the first write was given up on, a second one is out
        guard.stop("owner");
        guard.answered("a");
        guard.answered("a");
        guard.answered("a");
        assertEquals("the first one late, the second, one of two zeros", ToyGuard.Stop.SENDING, guard.stopState());
        guard.answered("a");
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void theCurveIsTheOneThePageDraws() {
        // The same numbers are in packages/shared/src/toy-play.test.ts.
        double[] at = { 0, 0.5, 3, 7.3, 13, 15.9, 16.4, 17.5, 21.9, 22.5, 24.1, 26.8, 27, 30 };
        double[] level = { 3, 2.775, 8, 4.3763, 2.4688, 4.9945, 5.5185, 1, 1, 2.3901, 4.6815, 5.261, 5.5406, 8 };
        for (int i = 0; i < at.length; i++) assertEquals("at " + at[i], level[i], TIDE.at(at[i], 3), 0.001);
    }

    @Test
    public void nothingIsLeftRunningWhateverTheOrder() {
        java.util.Random dice = new java.util.Random(4);
        for (int round = 0; round < 400; round++) {
            aFreshToy();
            toy.answersAfter = 20 + dice.nextInt(300);
            connect();
            for (int step = 0; step < 40; step++) {
                switch (dice.nextInt(9)) {
                    case 0: guard.open(HERS); break;
                    case 1: case 2: case 3: guard.command(dice.nextInt(21), dice.nextInt(60_000)); break;
                    case 4: guard.stop("owner"); break;
                    case 6: guard.open(GIVEN); break;
                    case 7: guard.run("given", time.now() + dice.nextInt(100), aPlay(dice), outcome -> {}); break;
                    case 5: guard.setLimits(ToyLimits.of(1 + dice.nextInt(20), 1 + dice.nextInt(120))); break;
                    default: time.pass(dice.nextInt(5_000));
                }
                assertTrue("never above her limit at the time it was sent", guard.level() <= 20);
                assertTrue("running always has STOP on screen", guard.level() == 0 || guard.active());
            }
            guard.stop("owner");
            time.pass(3_000);
            assertEquals("round " + round, 0, toy.level);
            assertEquals("round " + round, ToyGuard.Stop.CONFIRMED, guard.stopState());
            time.pass(3_600_000);
            assertEquals("round " + round + " an hour later", 0, toy.level);
        }
    }
}
