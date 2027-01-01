// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Before;
import org.junit.Test;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

/** Several pretend toys of different kinds at once, and everything that can go wrong with one of them. */
public class ToysTogetherTest {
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

    /** Does what it is told part by part, and answers without saying which command it means, like the SDK. */
    private final class Toy implements ToyGuard.Port {
        final String id;
        final String name;
        final List<ToyPart> parts;
        final Map<ToyPart, Integer> doing = new EnumMap<>(ToyPart.class);
        final List<String> heard = new ArrayList<>();
        long answersAfter = 50;
        boolean linked = false;
        boolean silent = false;
        /** Does as it is told, but one in so many answers never arrives. */
        int losesOneIn = 0;
        final Random luck = new Random(5);
        /** Parts that neither hear nor answer. */
        final Set<ToyPart> dead = EnumSet.noneOf(ToyPart.class);
        /** Parts whose command the SDK refuses to send. */
        final Set<ToyPart> refused = EnumSet.noneOf(ToyPart.class);
        int link = 0;

        Toy(String id, String name, ToyPart... parts) {
            this.id = id;
            this.name = name;
            this.parts = List.of(parts);
            for (ToyPart part : parts) doing.put(part, 0);
        }

        Toy connect() {
            linked = true;
            link++;
            guard.linked(id, name, parts, this);
            return this;
        }

        void drop() {
            linked = false;
            link++;
            guard.lost(id);
        }

        @Override public int set(ToyPart part, int step) {
            assertTrue(name + " can't " + part, parts.contains(part));
            assertTrue(name + " " + part + " at " + step + " is over her ceiling", step <= part.ceiling(guard.limits().level));
            if (part == ToyPart.VENT) throw new AssertionError("air is only ever let out by stopping");
            return tell(part, step);
        }
        @Override public int off(ToyPart part) { return tell(part, 0); }

        private int tell(ToyPart part, int step) {
            if (refused.contains(part)) throw new IllegalStateException("the SDK refused");
            heard.add(part.word() + " " + step);
            if (silent || dead.contains(part)) return 1;
            int on = link;
            time.after(answersAfter, () -> {
                if (!linked || on != link) return;
                doing.put(part, step);
                if (losesOneIn > 0 && luck.nextInt(losesOneIn) == 0) return;
                guard.answered(id);
            });
            return 1;
        }

        int at(ToyPart part) { return doing.get(part); }
        boolean still() {
            for (int step : doing.values()) if (step != 0) return false;
            return true;
        }
    }

    private static final ToyGuard.Grant GIVEN = new ToyGuard.Grant("given", "teacup", "Teacup", "house-1");

    private Time time;
    private ToyGuard guard;
    private Toy lush;
    private Toy nora;
    private Toy max;
    private Toy machine;
    private final List<ToyGuard.Outcome> heard = new ArrayList<>();
    private final List<List<String>> missed = new ArrayList<>();
    private final ToyGuard.Heard hear = new ToyGuard.Heard() {
        @Override public void heard(ToyGuard.Outcome outcome) { throw new AssertionError("asked for the names too"); }
        @Override public void heard(ToyGuard.Outcome outcome, List<String> names) { heard.add(outcome); missed.add(names); }
    };

    @Before
    public void fourToys() {
        time = new Time();
        guard = new ToyGuard(time, time, ToyLimits.of(8, 180), () -> {});
        lush = new Toy("a", "Lush", ToyPart.VIBRATE);
        nora = new Toy("b", "Nora", ToyPart.VIBRATE, ToyPart.VIBRATE2, ToyPart.ROTATE);
        max = new Toy("c", "Max", ToyPart.VIBRATE, ToyPart.PUMP, ToyPart.VENT);
        machine = new Toy("d", "Machine", ToyPart.THRUST);
        heard.clear();
        missed.clear();
    }

    private void given(Toy... toys) {
        for (Toy toy : toys) toy.connect();
        time.pass(1_000);
        assertTrue(guard.open(GIVEN));
        for (Toy toy : toys) toy.heard.clear();
    }

    private static ToyPlay hold(int level, double seconds) {
        return ToyPlay.of(List.of(ToyPlay.Phase.of("hold", seconds, 0, level, 0)), 0, null, "Teacup");
    }

    private ToyGuard.Answer play(int level, String toy, ToyPart part) {
        return guard.run("given", time.now() + 5_000, hold(level, 60), new ToyGuard.Target(toy, part), hear);
    }

    private ToyGuard.Answer play(int level) { return play(level, null, null); }

    @Test
    public void onePlayMovesEveryToyWithItsOwnFirstPart() {
        given(lush, nora, max, machine);
        ToyGuard.Answer answer = play(6);
        assertTrue(answer.sent());
        assertTrue("nothing is said before every toy has answered", heard.isEmpty());
        time.pass(3_000);
        assertEquals(List.of(ToyGuard.Outcome.LANDED), heard);
        assertEquals(List.of(List.of()), missed);
        assertEquals(6, lush.at(ToyPart.VIBRATE));
        assertEquals(6, nora.at(ToyPart.VIBRATE));
        assertEquals("both of its vibrators", 6, nora.at(ToyPart.VIBRATE2));
        assertEquals(0, nora.at(ToyPart.ROTATE));
        assertEquals(6, max.at(ToyPart.VIBRATE));
        assertEquals("a machine thrusts", 6, machine.at(ToyPart.THRUST));
    }

    @Test
    public void eachToyAndEachPartCanPlayItsOwnThing() {
        given(lush, nora);
        play(4, "Lush", null);
        play(7, "Nora", null);
        play(3, "Nora", ToyPart.ROTATE);
        time.pass(3_000);
        assertEquals(4, lush.at(ToyPart.VIBRATE));
        assertEquals("a named part joins in", 7, nora.at(ToyPart.VIBRATE));
        assertEquals(3, nora.at(ToyPart.ROTATE));
        play(5, "Nora", null);
        time.pass(3_000);
        assertEquals("without a part it takes the toy over", 0, nora.at(ToyPart.ROTATE));
        assertEquals(5, nora.at(ToyPart.VIBRATE));
        assertEquals("and leaves the others alone", 4, lush.at(ToyPart.VIBRATE));
        guard.quiet("Nora", hear);
        time.pass(500);
        assertTrue(nora.still());
        assertEquals(4, lush.at(ToyPart.VIBRATE));
        assertTrue(guard.isOpen());
    }

    @Test
    public void whatAToyCantDoIsRefusedAndNothingChanges() {
        given(lush, nora);
        assertEquals(ToyGuard.Refusal.NO_PART, play(5, "Lush", ToyPart.ROTATE).refusal);
        assertEquals(ToyGuard.Refusal.NO_PART, play(5, null, ToyPart.PUMP).refusal);
        assertEquals(ToyGuard.Refusal.NO_TOY, play(5, "Edge", null).refusal);
        assertTrue(lush.heard.isEmpty() && nora.heard.isEmpty() && heard.isEmpty());
        assertTrue("only the one that can", play(5, null, ToyPart.ROTATE).sent());
        time.pass(2_500);
        assertEquals(5, nora.at(ToyPart.ROTATE));
        assertTrue(lush.still());
    }

    @Test
    public void herCeilingCountsForEveryPartOnItsOwnScale() {
        given(nora, max, machine);
        for (ToyPart part : List.of(ToyPart.VIBRATE, ToyPart.ROTATE, ToyPart.THRUST, ToyPart.PUMP)) assertTrue(play(20, null, part).sent());
        time.pass(6_000);
        assertEquals(8, nora.at(ToyPart.VIBRATE));
        assertEquals(8, nora.at(ToyPart.ROTATE));
        assertEquals(8, machine.at(ToyPart.THRUST));
        assertEquals("8 of 20 is the first of three steps", 1, max.at(ToyPart.PUMP));
        guard.setLimits(ToyLimits.of(6, 180));
        time.pass(4_000);
        assertEquals("below 7 even the first step is too much", 0, max.at(ToyPart.PUMP));
        assertEquals(6, nora.at(ToyPart.ROTATE));
        assertEquals(ToyGuard.Refusal.CEILING, play(3, "Max", ToyPart.PUMP).refusal);
        assertEquals(1, ToyPart.PUMP.step(20, 13));
        assertEquals(2, ToyPart.PUMP.step(20, 14));
        assertEquals(3, ToyPart.PUMP.step(20, 20));
    }

    @Test
    public void thePumpIsNotRaisedAgainBeforeItCanBreathe() {
        guard.setLimits(ToyLimits.of(20, 600));
        given(max);
        guard.run("given", time.now() + 9, ToyPlay.of(List.of(ToyPlay.Phase.of("pulse", 60, 0, 20, 1)), 0, null, "Teacup"), new ToyGuard.Target(null, ToyPart.PUMP), hear);
        time.pass(60_000);
        long raised = max.heard.stream().filter((h) -> h.startsWith("pump") && !h.endsWith(" 0")).count();
        assertTrue("raised " + raised + " times in a minute", raised > 5 && raised <= 80);
        guard.stop("owner");
        time.pass(300);
        assertTrue("and STOP doesn't wait for a breath", max.still());
        assertTrue("and lets the air out", max.heard.get(max.heard.size() - 1).startsWith("vent"));
    }

    @Test
    public void oneStopEndsEverythingEverywhereAndWaitsForAllOfThem() {
        given(lush, nora, max, machine);
        play(8);
        play(8, null, ToyPart.ROTATE);
        play(8, null, ToyPart.PUMP);
        time.pass(4_000);
        machine.answersAfter = 900;
        heard.clear();
        guard.stop("owner", hear);
        assertNull(guard.grant());
        time.pass(100);
        assertTrue(lush.still() && nora.still() && max.still());
        assertEquals("one of them hasn't answered", ToyGuard.Stop.SENDING, guard.stopState());
        assertTrue(heard.isEmpty());
        assertFalse(guard.canOpen());
        time.pass(4_000);
        assertTrue(machine.still());
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
        assertEquals(List.of(ToyGuard.Outcome.LANDED), heard);
        assertFalse(guard.active());
    }

    @Test
    public void aSilentToyHoldsUpNoOtherAndIsNeverCalledStopped() {
        given(lush, nora);
        play(8);
        time.pass(2_000);
        nora.silent = true;
        heard.clear();
        missed.clear();
        guard.stop("owner", hear);
        time.pass(100);
        assertTrue("the other one stops at once", lush.still());
        time.pass(6_000);
        assertEquals(ToyGuard.Stop.UNCONFIRMED, guard.stopState());
        assertEquals(List.of(ToyGuard.Outcome.SILENT), heard);
        assertEquals(List.of(List.of("Nora")), missed);
        assertFalse(guard.canOpen());
        assertTrue("STOP stays on screen", guard.active());
        nora.heard.clear();
        time.pass(10_000);
        assertTrue("both parts are still being told", nora.heard.contains("vibrate 0") && nora.heard.contains("rotate 0"));
        nora.silent = false;
        time.pass(8_000);
        assertTrue(nora.still());
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void onePartThatDoesntAnswerIsNeverHiddenByTheOtherOne() {
        given(nora);
        play(8);
        play(8, null, ToyPart.ROTATE);
        time.pass(3_000);
        nora.dead.add(ToyPart.ROTATE);
        guard.stop("owner");
        for (int i = 0; i < 300; i++) {
            time.pass(100);
            assertTrue("after " + i, guard.stopState() != ToyGuard.Stop.CONFIRMED);
        }
        assertEquals(0, nora.at(ToyPart.VIBRATE));
        assertEquals(8, nora.at(ToyPart.ROTATE));
        assertEquals(ToyGuard.Stop.UNCONFIRMED, guard.stopState());
        nora.dead.clear();
        time.pass(12_000);
        assertTrue(nora.still());
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void aSecondVibratorThatDoesntAnswerIsNoticedToo() {
        Toy edge = new Toy("e", "Edge", ToyPart.VIBRATE, ToyPart.VIBRATE2);
        given(edge);
        assertEquals("she chooses one thing, not two", List.of(ToyPart.VIBRATE), guard.toy("e").parts);
        play(8);
        time.pass(3_000);
        assertEquals(8, edge.at(ToyPart.VIBRATE2));
        edge.dead.add(ToyPart.VIBRATE2);
        guard.stop("owner");
        for (int i = 0; i < 200; i++) {
            time.pass(100);
            assertTrue(guard.stopState() != ToyGuard.Stop.CONFIRMED);
        }
        edge.dead.clear();
        time.pass(12_000);
        assertTrue(edge.still());
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void aSlowToyWithTwoPartsStillGetsToConfirmed() {
        nora.answersAfter = 950;
        nora.connect();
        time.pass(12_000);
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void aCommandTheSdkRefusesDoesNotKeepTheRestFromStopping() {
        given(nora, lush);
        play(8);
        play(8, null, ToyPart.ROTATE);
        time.pass(3_000);
        nora.refused.add(ToyPart.VIBRATE);
        guard.stop("owner");
        time.pass(200);
        assertEquals(0, nora.at(ToyPart.ROTATE));
        assertTrue(lush.still());
        assertEquals(ToyGuard.Stop.SENDING, guard.stopState());
        nora.refused.clear();
        time.pass(3_000);
        assertTrue(nora.still());
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void aToyThatDropsInTheMiddleEndsItForAllAndIsToldZeroWhenItIsBack() {
        given(lush, nora);
        play(8);
        time.pass(2_000);
        nora.drop();
        time.pass(200);
        assertTrue(lush.still());
        assertFalse(guard.isOpen());
        assertEquals(ToyGuard.Stop.UNREACHABLE, guard.stopState());
        assertEquals(List.of("Nora"), guard.outOfReach());
        assertTrue(guard.onlyOutOfReach());
        assertFalse("nothing new while one may still be running", guard.canOpen());
        assertEquals(ToyGuard.Refusal.CONTROL_OFF, play(5).refusal);
        nora.heard.clear();
        nora.connect();
        assertEquals("back", guard.stopReason());
        assertFalse(guard.onlyGreeting());
        time.pass(1_000);
        assertTrue(nora.still());
        for (String line : nora.heard) assertTrue(line, line.endsWith(" 0"));
        assertTrue(guard.canOpen());
        assertFalse(guard.isOpen());
    }

    @Test
    public void herWordThatItIsOffOnlyClearsTheOneOutOfReach() {
        given(lush, nora);
        play(8);
        time.pass(2_000);
        lush.silent = true;
        nora.drop();
        assertFalse("one can still be sent a stop", guard.onlyOutOfReach());
        guard.clearedByHand();
        time.pass(6_000);
        assertEquals(ToyGuard.Stop.UNCONFIRMED, guard.stopState());
        lush.silent = false;
        time.pass(3_000);
        assertTrue(lush.still());
        assertTrue(guard.canOpen());
    }

    @Test
    public void anIdleToyThatDropsTakesNothingFromTheOthers() {
        given(lush, nora);
        play(6, "Lush", null);
        time.pass(2_000);
        nora.drop();
        time.pass(2_000);
        assertEquals(6, lush.at(ToyPart.VIBRATE));
        assertTrue(guard.isOpen());
        assertEquals(ToyGuard.Stop.NONE, guard.stopState());
        lush.drop();
        assertFalse(guard.isOpen());
    }

    @Test
    public void aToyThatJoinsInTheMiddleIsToldZeroAndDisturbsNobody() {
        given(lush);
        play(6);
        time.pass(2_000);
        nora.connect();
        assertEquals("no 'stopping' on screen", ToyGuard.Stop.NONE, guard.stopState());
        assertEquals(ToyGuard.Refusal.STOPPING, play(5, "Nora", null).refusal);
        time.pass(1_000);
        assertTrue("it starts nothing by itself", nora.still());
        assertEquals(6, lush.at(ToyPart.VIBRATE));
        assertTrue(play(5, "Nora", ToyPart.ROTATE).sent());
        time.pass(2_000);
        assertEquals(5, nora.at(ToyPart.ROTATE));
        assertEquals(6, lush.at(ToyPart.VIBRATE));
    }

    @Test
    public void aToyThatJoinsWhileStoppingGetsZeroToo() {
        given(lush);
        play(6);
        time.pass(2_000);
        lush.silent = true;
        guard.stop("owner");
        nora.connect();
        time.pass(1_000);
        assertEquals("the new one's answer isn't the old one's", ToyGuard.Stop.SENDING, guard.stopState());
        assertFalse(guard.canOpen());
        for (String line : nora.heard) assertTrue(line, line.endsWith(" 0"));
        lush.silent = false;
        time.pass(1_000);
        assertEquals(ToyGuard.Stop.CONFIRMED, guard.stopState());
    }

    @Test
    public void aToyThatConnectsAndNeverAnswersIsLeftOutAndHoldsUpNothing() {
        nora.silent = true;
        nora.connect();
        lush.connect();
        time.pass(6_000);
        assertTrue(guard.canOpen());
        assertTrue(guard.open(GIVEN));
        lush.heard.clear();
        assertTrue(play(5).sent());
        time.pass(2_000);
        assertEquals(5, lush.at(ToyPart.VIBRATE));
        assertEquals(List.of(List.of("Nora")), missed);
        for (String line : nora.heard) assertTrue(line, line.endsWith(" 0"));
        nora.drop();
        time.pass(500);
        assertEquals("and its going is no alarm", 5, lush.at(ToyPart.VIBRATE));
    }

    @Test
    public void whenOneToyStopsAnsweringMidPlayAllOfThemStop() {
        given(lush, nora);
        guard.run("given", time.now() + 9, ToyPlay.of(List.of(ToyPlay.Phase.of("wave", 30, 1, 8, 4)), 0, null, "Teacup"), hear);
        time.pass(3_000);
        nora.silent = true;
        time.pass(9_000);
        assertTrue(lush.still());
        assertFalse(guard.isOpen());
        assertEquals("no-answer", guard.stopReason());
        nora.silent = false;
        time.pass(8_000);
        assertTrue(nora.still());
    }

    @Test
    public void onePartThatStopsAnsweringMidPlayIsNoticedThoughTheOtherAnswers() {
        given(nora);
        ToyPlay wave = ToyPlay.of(List.of(ToyPlay.Phase.of("wave", 30, 1, 8, 3)), 0, null, "Teacup");
        guard.run("given", time.now() + 9, wave, new ToyGuard.Target("Nora", ToyPart.VIBRATE), hear);
        guard.run("given", time.now() + 9, wave, new ToyGuard.Target("Nora", ToyPart.ROTATE), hear);
        time.pass(3_000);
        nora.dead.add(ToyPart.ROTATE);
        time.pass(12_000);
        assertFalse(guard.isOpen());
        assertEquals("no-answer", guard.stopReason());
    }

    @Test
    public void eachPartHasItsOwnEndAndTheLastOneIsConfirmed() {
        given(nora);
        guard.run("given", time.now() + 9, ToyPlay.of(List.of(ToyPlay.Phase.of("hold", 20, 0, 6, 0)), 1, null, "Teacup"), new ToyGuard.Target(null, ToyPart.VIBRATE), hear);
        guard.run("given", time.now() + 9, ToyPlay.of(List.of(ToyPlay.Phase.of("hold", 8, 0, 6, 0)), 1, null, "Teacup"), new ToyGuard.Target(null, ToyPart.ROTATE), hear);
        time.pass(4_000);
        assertEquals(6, nora.at(ToyPart.ROTATE));
        time.pass(4_100);
        assertEquals("its own end", 0, nora.at(ToyPart.ROTATE));
        assertEquals(6, nora.at(ToyPart.VIBRATE));
        time.pass(12_100);
        assertTrue(nora.still());
        assertNull(guard.play());
        assertTrue(guard.isOpen());
    }

    @Test
    public void herMessageLetsEveryToyGoOnAndWithoutOneTheyAllEnd() {
        guard.setLimits(ToyLimits.of(8, 60));
        given(lush, nora);
        play(6);
        for (int i = 0; i < 3; i++) {
            time.pass(50_000);
            guard.renew("given", time.now() + 5_000);
        }
        assertNotNull(guard.play());
        time.pass(61_000);
        assertNull(guard.play());
        assertTrue("and he still has it", guard.isOpen());
        assertTrue(lush.still() && nora.still());
    }

    @Test
    public void namesAreTheirOwn() {
        assertEquals("Lush (2)", ToyWords.own("Lush", List.of("Lush")));
        assertEquals("Lush (3)", ToyWords.own("Lush", List.of("Lush", "Lush (2)")));
        assertEquals("Toy", ToyWords.own(null, List.of()));
        assertEquals("Lush, Nora and Max", ToyWords.list(List.of("Lush", "Nora", "Max")));
        assertEquals("Lush", ToyWords.list(List.of("Lush")));
    }

    /** Anything in any order, with toys that drop, come back, go silent and lose answers. After STOP nothing may be left running, or said to be stopped when it isn't. */
    @Test
    public void nothingIsLeftRunningWhateverHappens() {
        Random dice = new Random(Long.getLong("seed", 11));
        for (int round = 0; round < Integer.getInteger("rounds", 600); round++) {
            fourToys();
            List<Toy> all = List.of(lush, nora, max, machine);
            for (Toy toy : all) {
                toy.answersAfter = 10 + dice.nextInt(350);
                if (dice.nextInt(4) > 0) toy.connect();
            }
            for (int step = 0; step < 60; step++) {
                Toy toy = all.get(dice.nextInt(all.size()));
                ToyGuard.Target on = new ToyGuard.Target(dice.nextBoolean() ? null : toy.name, dice.nextBoolean() ? null : ToyPart.values()[dice.nextInt(ToyPart.values().length)]);
                switch (dice.nextInt(15)) {
                    case 14: toy.losesOneIn = dice.nextInt(3) == 0 ? 2 + dice.nextInt(20) : 0; break;
                    case 0: case 1: guard.open(GIVEN); break;
                    case 2: case 3: case 4: guard.run("given", time.now() + dice.nextInt(100), hold(1 + dice.nextInt(20), 1 + dice.nextInt(30)), on, outcome -> {}); break;
                    case 5: guard.command(dice.nextInt(21), dice.nextInt(20_000), on); break;
                    case 6: if (toy.linked) toy.drop(); break;
                    case 7: if (!toy.linked) toy.connect(); break;
                    case 8: toy.silent = dice.nextInt(3) == 0; break;
                    case 9: toy.dead.clear(); if (dice.nextInt(3) == 0) toy.dead.add(toy.parts.get(dice.nextInt(toy.parts.size()))); break;
                    case 10: if (dice.nextInt(3) == 0) guard.stop("owner"); else guard.quiet(toy.name, outcome -> {}); break;
                    case 11: guard.setLimits(ToyLimits.of(1 + dice.nextInt(20), 1 + dice.nextInt(120))); break;
                    default: time.pass(dice.nextInt(3_000));
                }
                if (guard.stopState() == ToyGuard.Stop.CONFIRMED && !guard.isOpen()) {
                    for (Toy one : all) if (one.linked) assertTrue("round " + round + " step " + step + ": " + one.name + " said stopped at " + one.doing, one.still());
                }
                for (Toy one : all) if (one.linked && !one.still()) assertTrue("round " + round + ": running with no STOP on screen", guard.active());
            }
            for (Toy toy : all) {
                toy.silent = false;
                toy.dead.clear();
                toy.losesOneIn = 0;
                if (!toy.linked) toy.connect();
            }
            guard.stop("owner");
            time.pass(30_000);
            for (Toy toy : all) assertTrue("round " + round + ": " + toy.name + " " + toy.doing, toy.still());
            assertEquals("round " + round, ToyGuard.Stop.CONFIRMED, guard.stopState());
            time.pass(3_600_000);
            for (Toy toy : all) assertTrue("round " + round + " an hour later", toy.still());
        }
    }
}
