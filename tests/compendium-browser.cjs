#!/usr/bin/env node
/**
 * Opaque-Box 4-Tier E2E Browser Test Suite for The Existential Compendium (3D & GLB Upgrade)
 *
 * Usage:
 *   node tests/compendium-browser.cjs --tier=1|2|3|4|all [--screenshots=<dir>] [--url=<baseUrl>] [--cdp-port=<port>] [--timeout-ms=<ms>]
 *
 * Exit codes:
 *   0: All selected tiers (and screenshot capture if requested) passed with 0 errors
 *   1: One or more assertions, runtime exceptions, network failures (>= 400), or WebGL errors failed
 *   2: Invalid CLI flag or missing prerequisite (google-chrome or chess2/node_modules/ws)
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const WS_PATH = path.join(REPO_ROOT, 'chess2', 'node_modules', 'ws');

let WebSocket;
try {
    WebSocket = require(WS_PATH);
} catch (err) {
    console.error(`ERROR: Missing WebSocket dependency at ${WS_PATH}: ${err.message}`);
    process.exit(2);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ============================================================================
// AUTHORITATIVE SPECIFICATION DATA (Derived from ORIGINAL_REQUEST.md,
// PROJECT.md, and spec_miner_e2e/handoff.md)
// ============================================================================

const REQUIRED_DOM_IDS = [
    'audio-toggle-btn', 'audio-dot', 'audio-label', 'answered-count-badge',
    'hud-val-util', 'hud-bar-util', 'hud-val-deon', 'hud-bar-deon',
    'hud-val-neur', 'hud-bar-neur', 'hud-val-absu', 'hud-bar-absu',
    'view-hub', 'hub-current-archetype', 'deck1-progress-pill', 'deck2-progress-pill',
    'view-stage', 'btn-prev-case', 'step-dots-container', 'btn-next-case',
    'stage-card-border', 'case-code-badge', 'case-domain-badge', 'case-author-badge',
    'svg-stage-wrapper', 'svg-canvas-container', 'svg-caption-pill', 'case-tension-pill',
    'scene-controls', 'scene-status', 'replay-action', 'case-title', 'case-setup',
    'briefing-header-label', 'briefing-chevron', 'briefing-content', 'choices-grid',
    'debrief-panel', 'user-selected-pill', 'poll-label-a', 'poll-label-b',
    'poll-bar-a', 'poll-bar-b', 'delta-badges-row', 'debrief-analysis-text',
    'next-btn-label', 'view-dossier', 'dossier-archetype-name', 'dossier-sub-archetype',
    'dossier-archetype-desc', 'radar-svg-container', 'dossier-metrics-list',
    'dossier-completion-stat', 'dossier-log-list', 'copy-report-btn',
    'modal-picker', 'picker-deck-subtitle', 'picker-deck-title', 'picker-list',
    'dock-hub', 'dock-part1', 'dock-part2', 'dock-dossier'
];

const SCENARIOS = [
    // Deck I (part1)
    {
        id: 'p1_1', deck: 'part1', index: 0,
        code: 'CASE 01 // 1967', author: 'Philippa Foot', title: 'The Trolley Problem',
        setup: 'A vintage red municipal tram has lost its brakes and is barreling toward a track fork. Five track workers are tied down on the main line. You stand next to a mechanical switch lever that can divert the tram onto a side spur—where one innocent worker is tied.',
        briefing: 'Introduced by Philippa Foot in 1967, the Trolley Problem isolates the conflict between negative duties (the duty not to kill) and positive duties (the duty to save lives). Utilitarianism sees a straightforward 5-to-1 arithmetic gain, whereas Kantian deontology questions whether pulling the lever makes you the direct author of a murder.',
        outcomeA: 'The trolley takes the side track. One dies; five survive.',
        outcomeB: 'The trolley stays on course. Five people die.',
        pollA: 76, pollB: 24,
        analysisA: 'You endorsed Act Utilitarianism. By intervening, you accepted moral agency for one death in exchange for a net preservation of four human lives.',
        analysisB: 'You prioritized Deontological Non-Maleficence. You refused to become an instrument of homicide, preserving moral purity while five died.'
    },
    {
        id: 'p1_2', deck: 'part1', index: 1,
        code: 'CASE 02 // 1985', author: 'Judith Jarvis Thomson', title: 'The Fat Man on the Footbridge',
        setup: 'You stand on a pedestrian footbridge overlooking the tracks. A runaway trolley approaches five tied workers. There is no switch lever this time—only a very heavy stranger leaning over the railing beside you. Pushing him onto the tracks will physically block the trolley, killing him but saving the five.',
        briefing: 'Judith Jarvis Thomson crafted this variation to expose why most people pull the lever in Case 01 but recoil here. The Doctrine of Double Effect distinguishes between foreseeing death as an unintended side effect (Case 01) versus actively using another person’s body purely as a physical brake pad (Case 02).',
        outcomeA: 'The trolley stops. Five survive; the stranger dies.',
        outcomeB: 'The trolley stays on course. Five people die.',
        pollA: 18, pollB: 82,
        analysisA: 'Cold-blooded mathematical consistency! While 82% of subjects balk at physical shoving, you treated 5 > 1 as invariant across mediums.',
        analysisB: 'You upheld Kant’s Second Formulation: never treat a human being merely as a means to an end, even when five lives hang in the balance.'
    },
    {
        id: 'p1_3', deck: 'part1', index: 2,
        code: 'CASE 03 // 1972', author: 'Peter Singer', title: 'The Drowning Child & The Bugatti',
        setup: 'Walking past a shallow ornamental pond on your way to an important brunch, you see a toddler flailing face-down. Saving the child takes 10 seconds and zero danger—but wading in will permanently destroy your $4,000 bespoke Italian suit and vintage timepiece.',
        briefing: 'Peter Singer’s famous essay "Famine, Affluence, and Morality" uses this scenario to trap our moral hypocrisy: almost everyone agrees it is monstrous to let the child drown to save a $4,000 suit, yet we routinely spend thousands on luxuries while children die of preventable diseases overseas.',
        outcomeA: 'You carry the child to safety. The suit is ruined.',
        outcomeB: 'You walk away. The child slips beneath the water.',
        pollA: 95, pollB: 5,
        analysisA: 'You passed the immediate proximity test—yet Singer notes that unless you wire $4,000 to malaria nets tonight, you value geographic closeness over life itself.',
        analysisB: 'Chillingly consistent with how modern consumers treat distant global suffering—you simply applied remote indifference to your local pond.'
    },
    {
        id: 'p1_4', deck: 'part1', index: 3,
        code: 'CASE 04 // 1976', author: 'Judith Jarvis Thomson', title: 'The Transplant Surgeon',
        setup: 'You are a brilliant transplant surgeon. Five patients in Ward B will die tonight without organs (two kidneys, two lungs, one heart). A completely healthy backpacker walks in for a routine checkup and falls asleep on your exam table. He is a universal donor. Nobody knows he is here.',
        briefing: 'If pure utilitarianism demands sacrificing one to save five (as in the Trolley Problem), why shouldn’t a surgeon harvest one healthy checkup patient to save five dying patients? This thought experiment proves that inviolable individual rights act as a "moral firewall" against pure outcome math.',
        outcomeA: 'Five patients receive organs. The healthy donor dies.',
        outcomeB: 'The donor is protected. Five patients cannot be saved.',
        pollA: 9, pollB: 91,
        analysisA: 'You took Utilitarianism to its terrifying logical conclusion. Five families celebrate tonight, though nobody will ever visit a clinic for a checkup again.',
        analysisB: 'You recognized that institutional trust and bodily autonomy outweigh raw body-count arithmetic.'
    },
    {
        id: 'p1_5', deck: 'part1', index: 4,
        code: 'CASE 05 // 1950', author: 'Flood, Dresher & Tucker', title: 'The Prisoner’s Dilemma',
        setup: 'You and your accomplice are locked in separate soundproof interrogation cells. If both stay silent, you each serve 1 year. If you snitch and they stay silent, you walk free (0 years) and they serve 10 years. If both snitch, you both serve 5 years.',
        briefing: 'Formulated at RAND Corporation in 1950, the Prisoner’s Dilemma demonstrates why two purely rational individuals might not cooperate even when it is in their collective best interest. Defecting strictly dominates cooperating from a self-interested perspective, trapping both players in a worse outcome.',
        outcomeA: 'You stay silent. Your partner’s decision is still unknown.',
        outcomeB: 'You confess. Your sentence still depends on your partner.',
        pollA: 34, pollB: 66,
        analysisA: 'You chose Kantian universalizability and solidarity over game-theoretic paranoia—exposing yourself to catastrophic betrayal if your partner is a rational economist.',
        analysisB: 'You played the dominant game-theoretic strategy. Individual rationality triumphed over collective welfare.'
    },
    {
        id: 'p1_6', deck: 'part1', index: 5,
        code: 'CASE 06 // 1958', author: 'Lawrence Kohlberg', title: 'The Heinz Dilemma',
        setup: 'Heinz’s wife is dying of a rare cancer. A local chemist discovered a radium compound that can save her, charging $2,000 (10x its $200 production cost). Heinz scrapes together $1,000 and begs for credit, but the chemist refuses: "I discovered it, I’m going to make money from it." Should Heinz break in tonight?',
        briefing: 'Psychologist Lawrence Kohlberg used this scenario to map his 6 Stages of Moral Development. Stage 4 (Law-and-Order) insists stealing is always wrong because society needs property rules; Stage 6 (Universal Ethical Principles) recognizes that the fundamental right to life supersedes commercial patent monopolies.',
        outcomeA: 'The glass breaks. You take the medicine for your wife.',
        outcomeB: 'You leave the medicine behind the locked window.',
        pollA: 86, pollB: 14,
        analysisA: 'Kohlberg Stage 6 reasoning: you subordinated statutory property law to a higher universal imperative of preserving human life.',
        analysisB: 'Kohlberg Stage 4 legalism: you prioritized the stability of institutional property statutes over an individual life.'
    },
    {
        id: 'p1_7', deck: 'part1', index: 6,
        code: 'CASE 07 // 1974', author: 'Robert Nozick', title: 'The Experience Machine',
        setup: 'Super-duper neuropsychologists have perfected a sensory tank. Once you plug your brain in, you will experience 80 years of extraordinary bliss—writing great novels, falling in love, basking in admiration—without ever suspecting you are floating in a dark lab vat. Do you plug in for life?',
        briefing: 'In "Anarchy, State, and Utopia" (1974), Robert Nozick designed this thought experiment to refute Ethical Hedonism. If subjective pleasure were the sole measure of a good life, everyone would plug in without hesitation. Our reluctance reveals we care about *actually doing* things and *living in contact with reality*.',
        outcomeA: 'You connect to the tank. The imagined life begins.',
        outcomeB: 'You disconnect and return to the world outside.',
        pollA: 27, pollB: 73,
        analysisA: 'Pure Hedonist! Since all experience is ultimately electrochemical firing in the cortex, you opted for guaranteed premium neurotransmitters.',
        analysisB: 'You validated Nozick’s thesis: human flourishing requires agency and truth, not merely pleasurable neural states.'
    },
    {
        id: 'p1_8', deck: 'part1', index: 7,
        code: 'CASE 08 // APPLIED', author: 'Modern Applied Ethics', title: 'The Ticking Time Bomb',
        setup: 'A thermonuclear device is hidden in a metropolis of 4 million people. The digital timer reads 04:59. You have custody of the operative who planted it; he smirks and refuses to speak. Standard interrogation has failed. Do you authorize extreme physical torture to extract the disarmament code?',
        briefing: 'This scenario tests whether moral absolutes (like the prohibition against torture) hold when the consequences become astronomical. "Threshold Deontologists" argue that moral duties hold up to a certain catastrophic threshold, after which consequentialist survival takes over.',
        outcomeA: 'You authorize torture. A reliable code is not guaranteed.',
        outcomeB: 'You refuse torture. The countdown continues.',
        pollA: 62, pollB: 38,
        analysisA: 'Threshold Consequentialist: when 4 million lives are at stake, you suspended absolute human rights prohibitions.',
        analysisB: 'Kantian Absolutist: *"Fiat justitia, ruat caelum"* (Let justice be done, though the heavens fall).'
    },
    {
        id: 'p1_9', deck: 'part1', index: 8,
        code: 'CASE 09 // 375 BC', author: 'Plato (The Republic)', title: 'The Ring of Gyges',
        setup: 'After an earthquake splits open an ancient bronze tomb, you discover a gold ring. Twisting its bezel inward renders you 100% invisible to human eyes, cameras, and forensic audits. No law or reputation penalty can ever touch you again. How do you live?',
        briefing: 'In Book II of Plato’s Republic, Glaucon challenges Socrates with the Ring of Gyges, arguing that no human is virtuous by choice—only out of fear of getting caught. If given both a "just man" and an "unjust man" invisibility rings, Glaucon claims both would follow the exact same path of self-interest.',
        outcomeA: 'You set the ring down and keep your principles.',
        outcomeB: 'You vanish. The coins vanish with you.',
        pollA: 41, pollB: 59,
        analysisA: 'Socratic Virtue Ethicist: you aligned with Plato’s conclusion that corrupting one’s own soul is worse than any material poverty.',
        analysisB: 'You proved Glaucon right: morality for you functions primarily as a social contract enforced by surveillance.'
    },
    {
        id: 'p1_10', deck: 'part1', index: 9,
        code: 'CASE 10 // 1984', author: 'Derek Parfit', title: 'The Repugnant Conclusion',
        setup: 'As cosmic architect, you must choose between two futures. World A contains 10 million humans living in ecstatic creative fulfillment (+100 utils each = 1 Billion total utils). World Z contains 100 trillion humans whose lives are barely worth living—eating plain potatoes in dim cubicles (+1 util each = 100 Trillion total utils).',
        briefing: 'In "Reasons and Persons" (1984), Derek Parfit showed that any ethical theory seeking to maximize *total* happiness inevitably prefers World Z over World A, because sheer population volume swamps individual quality of life. Parfit called this "The Repugnant Conclusion."',
        outcomeA: 'World A takes shape: fewer people, richer lives.',
        outcomeB: 'World Z fills up: vast numbers, barely tolerable lives.',
        pollA: 84, pollB: 16,
        analysisA: 'You rejected Total Utilitarianism in favor of Average/Quality-Weighted flourishing, escaping Parfit’s gray potato dystopia.',
        analysisB: 'Biting the bullet on Total Utilitarianism! You multiplied lukewarm existence by 100 trillion and declared victory.'
    },
    // Deck II (part2)
    {
        id: 'p2_1', deck: 'part2', index: 0,
        code: 'SOCIAL 01 // FLOOR 07', author: 'The Existential Elevator', title: 'The Existential Elevator',
        setup: 'You board the office elevator on Floor 1. At Floor 3, Davina from Accounting steps in. At Floor 7, she unleashes a wet cough and asks, "Big plans for the weekend?"—it is currently Tuesday at 9:14 AM. At Floor 12, the elevator jolts and halts between floors.',
        briefing: 'Sociologist Erving Goffman termed elevator etiquette "civil inattention"—acknowledging others’ presence just enough to show you aren’t a threat, then withdrawing gaze onto the Municipal Elevator Safety Certificate.',
        outcomeA: 'You edge away and stare at the floor indicator.',
        outcomeB: 'You fill the stalled elevator with weekend small talk.',
        pollA: 79, pollB: 21,
        analysisA: 'Diagnosis: Aggressive Floor-Watcher. You treated eye contact inside a 5x5 steel box as an existential breach of sovereignty.',
        analysisB: 'Diagnosis: Forced Weather Commentator. You sacrificed authentic silence on the altar of corporate geniality.'
    },
    {
        id: 'p2_2', deck: 'part2', index: 1,
        code: 'SOCIAL 02 // HR MEMO', author: 'Capitalism Edition', title: 'Trolley Problem: Corporate Edition',
        setup: 'A runaway Q3 Restructuring Initiative is hurtling down the tracks. Track A holds 5 unpaid summer interns; Track B holds 1 Senior VP whose stock options haven’t vested yet. Pulling the lever labeled "Send to Committee" saves the interns but triggers a mandatory 45-minute agile retrospective.',
        briefing: 'Modern managerial vocabulary converts ethical violence into frictionless spreadsheet verbs ("right-sizing", "sunsetting", "natural attrition"). The real dilemma is whether anyone can survive a 45-minute camera-on retrospective.',
        outcomeA: 'Five interns saved. One VP lost. Your calendar gains a retrospective.',
        outcomeB: 'Five interns lost. The VP and your calendar are untouched.',
        pollA: 42, pollB: 58,
        analysisA: 'Heroic sacrifice: you endured an unmuted Zoom retrospective with Miro boards just to save five interns.',
        analysisB: 'True Executive Material! By doing nothing, you protected shareholder alignment and avoided a meeting.'
    },
    {
        id: 'p2_3', deck: 'part2', index: 2,
        code: 'SOCIAL 03 // CLINIC', author: 'The Waiting Room', title: 'The Sterile Waiting Room',
        setup: 'Fluorescent tubes hum overhead. A wall-mounted TV blares a home shopping network at volume 88. The remote rests on a chair next to a dozing grandma. Simultaneously, a man across from you lets his iPhone play the default Marimba ringtone for 14 full rings before answering on speakerphone.',
        briefing: 'The Waiting Room exposes the tension between Hobbesian chaos and lockjawed politeness. How much sensory infringement will a citizen absorb before becoming a vigilante?',
        outcomeA: 'The noise continues. You keep your complaint to yourself.',
        outcomeB: 'You turn down the TV and ask him to stop the speakerphone.',
        pollA: 87, pollB: 13,
        analysisA: 'Diagnosis: Pathological Conflict Avoider. You chose internal organ damage over causing a 4-second social ripple.',
        analysisB: 'Diagnosis: Room Vigilante. Ten silent sufferers in the room secretly worshipped you while pretending to look at their shoes.'
    },
    {
        id: 'p2_4', deck: 'part2', index: 3,
        code: 'SOCIAL 04 // 11:42 PM', author: 'Communication Void', title: 'The Reply Guy / Communication Void',
        setup: 'Your phone screen illuminates with three simultaneous horrors: (1) A "Read 11:42 PM" timestamp on a vulnerable message you sent 72 hours ago; (2) An ex reacting to your story with a single 🔥 emoji; (3) A LinkedIn message asking for a "quick 15-minute sync to pick your brain."',
        briefing: 'Modern smartphones compress three distinct registers of human dread—romantic ambiguity, unread vulnerability, and unpaid professional extraction—into a single 6-inch glass rectangle.',
        outcomeA: 'Another paragraph sent. The meeting invitation is accepted.',
        outcomeB: 'You switch to airplane mode. The notifications disappear.',
        pollA: 26, pollB: 74,
        analysisA: 'Diagnosis: Neurotic Over-Explainer. You attempted to conquer ambiguity through sheer word count.',
        analysisB: 'Diagnosis: Digital Ghost. Refusing to perceive notifications is the ultimate 21st-century defense mechanism.'
    },
    {
        id: 'p2_5', deck: 'part2', index: 4,
        code: 'SOCIAL 05 // ZENO’S CRUMB', author: 'Breakroom Calculus', title: 'The Last Cookie in the Breakroom',
        setup: 'On the office breakroom counter sits a greasy pink bakery box containing 1/8th of a cinnamon Danish. It has been halved four separate times by coworkers too polite to take the last piece, reducing it to a 12-millimeter sliver. As your hand hovers over it, Gareth from Legal walks in for coffee.',
        briefing: 'Known in office anthropology as "Zeno’s Pastry Paradox": because taking the final piece requires disposing of the box and admitting gluttony, polite workers infinitely bisect the remaining pastry until it reaches subatomic scale.',
        outcomeA: 'You eat the last piece and clear the plate.',
        outcomeB: 'You halve the sliver. The next person inherits the problem.',
        pollA: 54, pollB: 46,
        analysisA: 'Pragmatic Finisher: you liberated the breakroom counter from a stale cardboard box.',
        analysisB: 'Zeno’s Disciple: you preserved plausible deniability by leaving a 2-gram crumb inside a giant cardboard box.'
    },
    {
        id: 'p2_6', deck: 'part2', index: 5,
        code: 'SOCIAL 06 // 06:15 PM', author: 'Cancellation Protocol', title: 'The Dinner Party Cancellation Protocol',
        setup: 'It is Friday at 6:15 PM. Four days ago, an optimistic version of you RSVP’d "Can’t wait!!" to a dinner party 35 minutes across town at 7:00 PM. Present-you is horizontal in sweatpants, experiencing acute dread at the thought of putting on hard pants and being perceived.',
        briefing: 'Philosopher Derek Parfit explored how our "Future Self" is almost a distinct person to whom our "Past Self" Recklessly signs contracts. At 6:15 PM, the bill comes due.',
        outcomeA: 'Cancellation sent. You settle back onto the couch.',
        outcomeB: 'You get dressed and head out to keep your promise.',
        pollA: 71, pollB: 29,
        analysisA: 'The illicit euphoria of canceling plans is the closest humanity ever gets to pure Nozickian Experience Machine bliss.',
        analysisB: 'Kantian Duty Champion: you honored a promise made by your delusional Tuesday self.'
    },
    {
        id: 'p2_7', deck: 'part2', index: 6,
        code: 'SOCIAL 07 // LANE 04', author: 'Queue Game Theory', title: 'The Infinite Supermarket Queue',
        setup: 'You are in the "12 Items or Fewer" lane with 4 items. The shopper ahead has 19 items, including unlabelled organic turnips requiring manual PLU binder lookup. Suddenly, Lane 5 flashes green: "I can help whoever’s next!" A guy who just walked up behind you lunges for Lane 5.',
        briefing: 'Queue lines are micro-societies governed by strict First-In-First-Out (FIFO) distributive justice. When a new register opens, the FIFO order shatters into a Hobbesian state of nature.',
        outcomeA: 'You reach Lane 5 first with your basket.',
        outcomeB: 'The newcomer takes Lane 5. You keep waiting.',
        pollA: 64, pollB: 36,
        analysisA: 'Diagnosis: Queue Tactician. You defended chronological seniority against opportunistic line-jumpers.',
        analysisB: 'Diagnosis: Polite Sufferer. You traded 9 minutes of your finite lifespan to avoid looking eager in a grocery store.'
    },
    {
        id: 'p2_8', deck: 'part2', index: 7,
        code: 'SOCIAL 08 // WORKDAY', author: 'HR Portal Honesty', title: 'The Job Application Honesty Test',
        setup: 'After uploading your PDF resume, the portal forces you to manually re-type your entire work history into 40 text boxes, followed by a mandatory essay field: "Why are you deeply passionate about B2B Enterprise Freight Reconciliation at Acme Corp?"',
        briefing: 'Philosopher Harry Frankfurt’s treatise "On Bullshit" distinguishes the liar (who cares about truth and hides it) from the bullshitter (who participates in a ritual where neither party cares about truth).',
        outcomeA: 'Your polished enthusiasm goes to the hiring portal.',
        outcomeB: 'Your honest answer goes to the hiring portal.',
        pollA: 83, pollB: 17,
        analysisA: 'Performative Pragmatist: you recited the liturgical chant required to exchange labor for rent money.',
        analysisB: 'Radical Truth-Teller: the AI screening filter rejected your application in 0.004 seconds, but Diogenes is proud of you.'
    },
    {
        id: 'p2_9', deck: 'part2', index: 8,
        code: 'SOCIAL 09 // 06:30 AM', author: 'The Mirror Problem', title: 'The Mirror Problem (Morning Crisis)',
        setup: 'Your alarm sounds at 6:30 AM. Your half-conscious brain proposes a mathematical theorem: "If we hit the 9-minute snooze button 4 times, we can skip breakfast, shower in 90 seconds, and still make the train." Once in the shower, you begin winning a heated argument from 2019.',
        briefing: 'Why is the snooze button 9 minutes long? Early mechanical gears couldn’t do 10. Yet those 9 minutes represent humanity’s purest confrontation with the absurdity of daily repetition (Camus’ Myth of Sisyphus).',
        outcomeA: 'Four snoozes later, it is 7:06. Time to rush.',
        outcomeB: 'You switch off the alarm and get out of bed.',
        pollA: 81, pollB: 19,
        analysisA: 'Diagnosis: Snooze Gambler. You chose four tiny deaths and resurrections before sprinting out the door with wet hair.',
        analysisB: 'Diagnosis: Stoic Early-Riser. Society both respects and deeply fears anyone who wakes on the first chime.'
    },
    {
        id: 'p2_10', deck: 'part2', index: 9,
        code: 'SOCIAL 10 // AISLE ∞', author: 'Existential Consumerism', title: 'The Void Supermarket',
        setup: 'You stand in Aisle 7 before 45 brands of Extra Virgin Olive Oil with subtly different serif typography, paralysed by whether you are a "cold-pressed Tuscan estate" person or a "rustic ceramic bottle" person. At self-checkout, the terminal asks: "Donate $1 to end existential dread?" with a line of shoppers watching your screen.',
        briefing: 'Barry Schwartz’s "Paradox of Choice" meets Jean Baudrillard’s consumer society: we no longer consume products for utility, but as identity signifiers—culminating in public guilt prompts on touchscreen terminals.',
        outcomeA: 'No donation added. Your receipt prints.',
        outcomeB: 'One dollar added. Your receipt prints.',
        pollA: 67, pollB: 33,
        analysisA: 'You refused to subsidize a conglomerate’s tax write-off, though you still spent 4 minutes agonizing over serif olive oil labels.',
        analysisB: 'Like medieval indulgences, you paid $1.00 to appease the glowing self-checkout deity.'
    }
];

const SCENARIO_BY_ID = Object.fromEntries(SCENARIOS.map((s) => [s.id, s]));

const REPRESENTATIVE_SCREENSHOT_IDS = [
    'p1_1', 'p1_2', 'p1_3', 'p1_4', 'p1_7', 'p1_9', 'p1_10',
    'p2_1', 'p2_4', 'p2_5', 'p2_9', 'p2_10'
];

const TIER3_CANVAS_DIFF_IDS = [
    'p1_1', 'p1_2', 'p1_3', 'p1_4', 'p1_6', 'p1_7', 'p1_9', 'p1_10',
    'p2_1', 'p2_3', 'p2_4', 'p2_5', 'p2_9', 'p2_10'
];

// ============================================================================
// CLI PARSING
// ============================================================================

function parseCliArgs(argv) {
    const opts = {
        tiers: null,
        screenshotsDir: null,
        url: null,
        cdpPort: null,
        timeoutMs: 15000
    };

    for (const arg of argv) {
        if (arg === '--help' || arg === '-h') {
            console.log(
                'Usage: node tests/compendium-browser.cjs --tier=1|2|3|4|all [--screenshots=<dir>] [--url=<baseUrl>] [--cdp-port=<port>] [--timeout-ms=<ms>]'
            );
            process.exit(0);
        } else if (arg.startsWith('--tier=')) {
            const raw = arg.slice('--tier='.length).trim();
            if (!raw) {
                console.error('ERROR: --tier value cannot be empty.');
                process.exit(2);
            }
            const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
            const set = new Set();
            for (const p of parts) {
                if (p === 'all') {
                    set.add(1); set.add(2); set.add(3); set.add(4);
                } else if (['1', '2', '3', '4'].includes(p)) {
                    set.add(Number(p));
                } else {
                    console.error(`ERROR: Invalid --tier value "${p}". Expected 1, 2, 3, 4, or all.`);
                    process.exit(2);
                }
            }
            opts.tiers = [...set].sort((a, b) => a - b);
        } else if (arg.startsWith('--screenshots=')) {
            const dir = arg.slice('--screenshots='.length).trim();
            if (!dir) {
                console.error('ERROR: --screenshots value cannot be empty.');
                process.exit(2);
            }
            opts.screenshotsDir = path.resolve(dir);
        } else if (arg.startsWith('--url=')) {
            const rawUrl = arg.slice('--url='.length).trim().replace(/\/+$/, '');
            if (!/^https?:\/\/.+/.test(rawUrl)) {
                console.error(`ERROR: Invalid --url value "${rawUrl}".`);
                process.exit(2);
            }
            opts.url = rawUrl;
        } else if (arg.startsWith('--cdp-port=')) {
            const port = Number(arg.slice('--cdp-port='.length).trim());
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
                console.error('ERROR: Invalid --cdp-port value.');
                process.exit(2);
            }
            opts.cdpPort = port;
        } else if (arg.startsWith('--timeout-ms=')) {
            const ms = Number(arg.slice('--timeout-ms='.length).trim());
            if (!Number.isInteger(ms) || ms < 500) {
                console.error('ERROR: Invalid --timeout-ms value (must be integer >= 500).');
                process.exit(2);
            }
            opts.timeoutMs = ms;
        } else {
            console.error(`ERROR: Unknown CLI argument "${arg}".`);
            process.exit(2);
        }
    }

    if (opts.tiers === null) {
        opts.tiers = opts.screenshotsDir ? [] : [1, 2, 3, 4];
    }
    return opts;
}

// ============================================================================
// BUILT-IN STATIC HTTP SERVER
// ============================================================================

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.glb': 'model/gltf-binary',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8'
};

function startStaticServer(rootDir) {
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            try {
                const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
                let pathname = decodeURIComponent(reqUrl.pathname);

                if (pathname === '/favicon.ico') {
                    res.writeHead(204);
                    res.end();
                    return;
                }

                if (pathname === '/') pathname = '/index.html';

                let filePath = path.resolve(rootDir, '.' + pathname);
                if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
                    res.writeHead(403);
                    res.end('Forbidden');
                    return;
                }

                // cleanUrls fallback matching vercel.json ("cleanUrls": true)
                if (!fs.existsSync(filePath) && path.extname(filePath) === '' && fs.existsSync(filePath + '.html')) {
                    filePath = filePath + '.html';
                }
                if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
                    const idxPath = path.join(filePath, 'index.html');
                    if (fs.existsSync(idxPath)) filePath = idxPath;
                }

                if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
                    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                    res.end('Not Found');
                    return;
                }

                const ext = path.extname(filePath).toLowerCase();
                const contentType = MIME_TYPES[ext] || 'application/octet-stream';
                const data = fs.readFileSync(filePath);
                res.writeHead(200, {
                    'Content-Type': contentType,
                    'Content-Length': data.length,
                    'Cache-Control': 'no-store'
                });
                res.end(data);
            } catch (err) {
                res.writeHead(500);
                res.end(err.message);
            }
        });

        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
        });
    });
}

// ============================================================================
// EPHEMERAL CHROME LAUNCHER & CDP CLIENT
// ============================================================================

function findChromeBinary() {
    try {
        const out = execFileSync('which', ['google-chrome'], { encoding: 'utf8' }).trim();
        if (out) return out;
    } catch (_) {}
    if (fs.existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome';
    return null;
}

async function launchEphemeralChrome() {
    const chromeBin = findChromeBinary();
    if (!chromeBin) {
        console.error('ERROR: google-chrome binary not found in PATH or /usr/bin/google-chrome.');
        process.exit(2);
    }

    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'compendium-chrome-'));
    const args = [
        '--headless=new',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--window-size=1440,900',
        '--no-first-run',
        '--no-default-browser-check',
        'about:blank'
    ];

    const child = spawn(chromeBin, args, {
        env: { ...process.env, HOME: '/tmp' },
        stdio: ['ignore', 'pipe', 'pipe']
    });

    let stderrLog = '';
    child.stderr.on('data', (chunk) => {
        stderrLog += chunk.toString();
    });

    const activePortFile = path.join(userDataDir, 'DevToolsActivePort');
    let port = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
        if (child.exitCode !== null) {
            throw new Error(`Chrome exited prematurely with code ${child.exitCode}: ${stderrLog}`);
        }
        if (fs.existsSync(activePortFile)) {
            const lines = fs.readFileSync(activePortFile, 'utf8').trim().split('\n');
            const parsed = Number(lines[0]);
            if (Number.isInteger(parsed) && parsed > 0) {
                port = parsed;
                break;
            }
        }
        const m = stderrLog.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) {
            port = Number(m[1]);
            break;
        }
        await delay(60);
    }

    if (!port) {
        try { child.kill('SIGKILL'); } catch (_) {}
        fs.rmSync(userDataDir, { recursive: true, force: true });
        throw new Error(`Timed out waiting for Chrome DevTools port. stderr: ${stderrLog}`);
    }

    async function cleanup() {
        try {
            if (child.exitCode === null) {
                child.kill('SIGTERM');
                const end = Date.now() + 1500;
                while (child.exitCode === null && Date.now() < end) {
                    await delay(50);
                }
                if (child.exitCode === null) {
                    child.kill('SIGKILL');
                    const killEnd = Date.now() + 500;
                    while (child.exitCode === null && Date.now() < killEnd) {
                        await delay(40);
                    }
                }
            }
        } catch (_) {}
        try {
            fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        } catch (_) {}
    }

    return { port, child, cleanup };
}

async function connectCdp(port, baseUrl, defaultTimeoutMs) {
    let pageTarget = null;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
        try {
            const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
            pageTarget = targets.find((t) => t.type === 'page');
            if (pageTarget && pageTarget.webSocketDebuggerUrl) break;
        } catch (_) {}
        await delay(50);
    }
    if (!pageTarget) {
        throw new Error(`No CDP page target found on port ${port}`);
    }

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
    });

    let nextId = 0;
    const pending = new Map();

    const gate = {
        exceptions: [],
        loadingFailed: [],
        httpErrors: [],
        externalRequests: [],
        consoleErrors: [],
        observedGlbUrls: new Map(), // url -> status
        lastMainDocStatus: null,
        reset() {
            this.exceptions.length = 0;
            this.loadingFailed.length = 0;
            this.httpErrors.length = 0;
            this.externalRequests.length = 0;
            this.consoleErrors.length = 0;
            this.observedGlbUrls.clear();
            this.lastMainDocStatus = null;
        }
    };

    const requestUrlMap = new Map();

    ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.id) {
            const entry = pending.get(msg.id);
            if (entry) {
                pending.delete(msg.id);
                if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${JSON.stringify(msg.error)}`));
                else entry.resolve(msg.result);
            }
            return;
        }

        if (msg.method === 'Runtime.exceptionThrown') {
            const det = msg.params.exceptionDetails || {};
            const text = det.exception?.description || det.text || JSON.stringify(det);
            gate.exceptions.push(text);
        } else if (msg.method === 'Network.requestWillBeSent') {
            const url = msg.params.request?.url || '';
            requestUrlMap.set(msg.params.requestId, url);
            if ((url.startsWith('http://') || url.startsWith('https://')) && !url.startsWith(baseUrl)) {
                gate.externalRequests.push(url);
            }
        } else if (msg.method === 'Network.loadingFailed') {
            const url = requestUrlMap.get(msg.params.requestId) || msg.params.requestId;
            gate.loadingFailed.push(`${url} (${msg.params.errorText || 'failed'})`);
        } else if (msg.method === 'Network.responseReceived') {
            const resp = msg.params.response || {};
            const url = resp.url || '';
            const status = resp.status;
            if (msg.params.type === 'Document') {
                gate.lastMainDocStatus = status;
            }
            let pathname = '';
            try { pathname = new URL(url).pathname; } catch (_) {}
            if (status >= 400 && pathname !== '/favicon.ico') {
                gate.httpErrors.push(`${status} ${url}`);
            }
            const ct = (resp.headers?.['content-type'] || resp.headers?.['Content-Type'] || '').toLowerCase();
            if (pathname.endsWith('.glb') || ct.includes('model/gltf-binary')) {
                gate.observedGlbUrls.set(url, status);
            }
        } else if (msg.method === 'Runtime.consoleAPICalled') {
            if (msg.params.type === 'error') {
                const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
                gate.consoleErrors.push(`console.error: ${text}`);
            }
        } else if (msg.method === 'Log.entryAdded') {
            const entry = msg.params.entry || {};
            if (entry.level === 'error') {
                const text = entry.text || '';
                gate.consoleErrors.push(`Log.error: ${text}`);
            }
        }
    });

    function call(method, params = {}) {
        return new Promise((resolve, reject) => {
            const id = ++nextId;
            pending.set(id, { resolve, reject, method });
            ws.send(JSON.stringify({ id, method, params }));
        });
    }

    async function js(expression) {
        const res = await call('Runtime.evaluate', {
            expression,
            returnByValue: true,
            awaitPromise: true
        });
        if (res.exceptionDetails) {
            throw new Error(`JS eval error: ${JSON.stringify(res.exceptionDetails)}`);
        }
        return res.result?.value;
    }

    async function until(expr, timeout = defaultTimeoutMs, pollMs = 50) {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
            if (await js(expr)) return;
            await delay(pollMs);
        }
        throw new Error(`Timed out after ${timeout}ms waiting for: ${expr}`);
    }

    async function navigate(relPath) {
        const targetUrl = `${baseUrl}${relPath}`;
        gate.lastMainDocStatus = null;
        await call('Page.navigate', { url: targetUrl });
        await until('document.readyState === "complete"');
        // Allow module scripts a brief tick to initialize window globals
        await delay(120);
        return gate.lastMainDocStatus;
    }

    async function setViewport(width, height, mobile = false) {
        await call('Emulation.setDeviceMetricsOverride', {
            width,
            height,
            deviceScaleFactor: 1,
            mobile
        });
        await delay(100);
    }

    async function captureStageCanvasPng() {
        await js(`(() => {
            const el = document.getElementById('svg-canvas-container');
            if (el) el.scrollIntoView({ behavior: 'instant', block: 'center' });
        })()`);
        await delay(120);
        const rect = await js(`(() => {
            const el = document.getElementById('svg-canvas-container');
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {
                x: Math.max(0, Math.floor(r.left)),
                y: Math.max(0, Math.floor(r.top)),
                width: Math.max(1, Math.floor(r.width)),
                height: Math.max(1, Math.floor(r.height))
            };
        })()`);
        assert(rect && rect.width > 0 && rect.height > 0, 'Stage container has valid bounding rect');
        const shot = await call('Page.captureScreenshot', {
            format: 'png',
            clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 }
        });
        return Buffer.from(shot.data, 'base64');
    }

    async function assertGlobalErrorGate(label) {
        assert.equal(gate.exceptions.length, 0, `[${label}] Runtime.exceptionThrown: ${JSON.stringify(gate.exceptions)}`);
        assert.equal(gate.loadingFailed.length, 0, `[${label}] Network.loadingFailed: ${JSON.stringify(gate.loadingFailed)}`);
        assert.equal(gate.httpErrors.length, 0, `[${label}] HTTP >= 400: ${JSON.stringify(gate.httpErrors)}`);
        assert.equal(gate.externalRequests.length, 0, `[${label}] External non-local requests: ${JSON.stringify(gate.externalRequests)}`);
        assert.equal(gate.consoleErrors.length, 0, `[${label}] WebGL/Console errors: ${JSON.stringify(gate.consoleErrors)}`);
        const hasHook = await js('typeof window.__compendium3d === "function"');
        assert(hasHook, `[${label}] window.__compendium3d diagnostic hook must exist`);
        const diag = await js('window.__compendium3d()');
        assert.equal(diag.contextLostCount, 0, `[${label}] WebGL contextLostCount must be 0, got ${diag.contextLostCount}`);
    }

    await call('Runtime.enable');
    await call('Page.enable');
    await call('Network.enable');
    await call('Log.enable');
    await call('DOM.enable');

    return {
        ws, gate, delay, call, js, until, navigate, setViewport, captureStageCanvasPng, assertGlobalErrorGate,
        close() {
            try { ws.close(); } catch (_) {}
        }
    };
}

// ============================================================================
// SHARED UI INTERACTION HELPERS (STRICTLY OPAQUE-BOX)
// ============================================================================

const COMPENDIUM_PATH = '/games/puzzles/existential_philosophical_game_compendium.html';
const COMPENDIUM_CLEAN_PATH = '/games/puzzles/existential_philosophical_game_compendium';
const COMPENDIUM_MIRROR_PATH = '/existential_philosophical_game_compendium.html';

function makeRunner(tierLabel) {
    const results = { tier: tierLabel, passed: 0, failed: 0, total: 0, failures: [] };
    async function check(label, fn) {
        results.total++;
        try {
            await fn();
            results.passed++;
            console.log(`PASS [${tierLabel}] ${label}`);
        } catch (err) {
            results.failed++;
            const msg = err?.message || String(err);
            results.failures.push({ label, error: msg });
            console.log(`FAIL [${tierLabel}] ${label} :: ${msg}`);
        }
    }
    function printSummary() {
        console.log(`${tierLabel.toUpperCase()} SUMMARY: ${results.passed}/${results.total} passed`);
    }
    return { results, check, printSummary };
}

async function launchDeckFromHub(cdp, deckKey) {
    const selector = `button[onclick="app.startDeck('${deckKey}', 0)"]`;
    await cdp.js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await cdp.until(`!document.getElementById('view-stage').classList.contains('hidden')`);
    await cdp.delay(100);
}

async function resetViaHub(cdp) {
    await cdp.js(`document.getElementById('dock-hub').click()`);
    await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
    await cdp.js(`document.querySelector('button[onclick="app.resetAllProgress()"]').click()`);
    await cdp.until(`document.getElementById('answered-count-badge').textContent.trim() === '0/20'`);
}

async function jumpToScenarioStep(cdp, deckKey, index) {
    const dockSel = deckKey === 'part1' ? '#dock-part1' : '#dock-part2';
    await cdp.js(`document.querySelector(${JSON.stringify(dockSel)}).click()`);
    await cdp.until(`!document.getElementById('view-stage').classList.contains('hidden')`);
    await cdp.until(`document.querySelectorAll('#step-dots-container button').length === 10`);
    await cdp.js(`document.querySelectorAll('#step-dots-container button')[${index}].click()`);
    await cdp.delay(80);
}

async function waitForScenarioMounted(cdp, scenarioId) {
    await cdp.until(`(() => {
        if (typeof window.__compendium3d !== 'function') return false;
        const d = window.__compendium3d();
        return d && d.activeScenario === ${JSON.stringify(scenarioId)} && d.hasCanvas && d.triangles > 0;
    })()`);
    await cdp.delay(80);
}

async function clickChoiceAndWait(cdp, choiceIdx, checkInFlight = false) {
    const btnSel = `#choices-grid button:nth-child(${choiceIdx + 1})`;
    await cdp.js(`document.querySelector(${JSON.stringify(btnSel)}).click()`);
    if (checkInFlight) {
        const busyState = await cdp.js(`(() => ({
            status: document.getElementById('scene-status').textContent.trim(),
            ariaBusy: document.getElementById('svg-stage-wrapper').getAttribute('aria-busy'),
            replayDisabled: document.getElementById('replay-action').disabled
        }))()`);
        // Note: under prefers-reduced-motion it completes immediately; otherwise it is in-flight
        if (busyState.ariaBusy === 'true') {
            assert(busyState.status.endsWith('…'), `In-flight status should end with ellipsis, got "${busyState.status}"`);
            assert.equal(busyState.replayDisabled, true, 'Replay button must be disabled during animation');
        }
    }
    await cdp.until(`(() => {
        const debrief = document.getElementById('debrief-panel');
        const busy = document.getElementById('svg-stage-wrapper').getAttribute('aria-busy');
        const d = typeof window.__compendium3d === 'function' ? window.__compendium3d() : null;
        return debrief && !debrief.classList.contains('hidden') && busy === 'false' && d && d.progress === 1;
    })()`);
    await cdp.delay(80);
}

async function verifyGlbUrlsOverHttp(glbUrlMap) {
    assert.equal(glbUrlMap.size, 22, `Expected 22 .glb asset requests over HTTP, got ${glbUrlMap.size}`);
    for (const [url, status] of glbUrlMap.entries()) {
        assert.equal(status, 200, `GLB HTTP status expected 200 for ${url}, got ${status}`);
        const res = await fetch(url);
        assert.equal(res.status, 200, `Direct fetch of ${url} failed with status ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        assert(buf.length > 12, `GLB ${url} is too small (${buf.length} bytes)`);
        assert.equal(buf.readUInt32LE(0), 0x46546c67, `GLB ${url} invalid magic header`);
        assert.equal(buf.readUInt32LE(4), 2, `GLB ${url} expected glTF version 2`);
        assert.equal(buf.readUInt32LE(8), buf.length, `GLB ${url} declared byteLength mismatch`);
    }
}

async function assertNoHorizontalOverflow(cdp, contextLabel) {
    const dims = await cdp.js(`({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth
    })`);
    assert(
        dims.scrollWidth <= dims.clientWidth,
        `${contextLabel}: horizontal overflow detected (scrollWidth=${dims.scrollWidth} > clientWidth=${dims.clientWidth})`
    );
}

// ============================================================================
// TIER 1 — FEATURE COVERAGE (All 26 Features, >=5 Assertions per Area)
// ============================================================================

async function runTier1(cdp, opts) {
    const runner = makeRunner('Tier 1');
    const { check } = runner;
    cdp.gate.reset();
    await cdp.setViewport(1440, 900, false);

    // Group 1A: Boot, Offline Parity, GLB Asset Pipeline & Singleton Stage
    await check('1A.1 Primary HTML boots HTTP 200 with exact title', async () => {
        const status = await cdp.navigate(COMPENDIUM_PATH);
        assert.equal(status, 200, `Expected HTTP 200, got ${status}`);
        const title = await cdp.js('document.title');
        assert.equal(title, 'The Existential Compendium');
    });

    await check('1A.2 Zero network failures & zero external requests on boot', async () => {
        assert.equal(cdp.gate.loadingFailed.length, 0, `Network.loadingFailed: ${JSON.stringify(cdp.gate.loadingFailed)}`);
        assert.equal(cdp.gate.externalRequests.length, 0, `External requests: ${JSON.stringify(cdp.gate.externalRequests)}`);
        assert.equal(cdp.gate.httpErrors.length, 0, `HTTP >= 400: ${JSON.stringify(cdp.gate.httpErrors)}`);
    });

    await check('1A.3 All 63 contracted DOM IDs exist on primary HTML', async () => {
        const missing = await cdp.js(`(${JSON.stringify(REQUIRED_DOM_IDS)}).filter(id => !document.getElementById(id))`);
        assert.deepEqual(missing, [], `Missing DOM IDs: ${JSON.stringify(missing)}`);
    });

    await check('1A.4 Contracted window globals (app, soundEngine, sceneDirector, __compendium3d)', async () => {
        const globals = await cdp.js(`({
            app: typeof window.app,
            soundEngine: typeof window.soundEngine,
            sceneDirector: typeof window.sceneDirector,
            hook: typeof window.__compendium3d
        })`);
        assert.equal(globals.app, 'object', 'window.app must be object');
        assert.equal(globals.soundEngine, 'object', 'window.soundEngine must be object');
        assert.equal(globals.sceneDirector, 'object', 'window.sceneDirector must be object');
        assert.equal(globals.hook, 'function', 'window.__compendium3d must be function');
    });

    await check('1A.5 Clean URL and root mirror HTML parity (200, zero errors, 63 IDs)', async () => {
        if (!opts.url) {
            const cleanStatus = await cdp.navigate(COMPENDIUM_CLEAN_PATH);
            assert.equal(cleanStatus, 200, `Expected HTTP 200 on cleanUrl ${COMPENDIUM_CLEAN_PATH}`);
            const cleanMissing = await cdp.js(`(${JSON.stringify(REQUIRED_DOM_IDS)}).filter(id => !document.getElementById(id))`);
            assert.deepEqual(cleanMissing, [], `Clean URL missing IDs: ${JSON.stringify(cleanMissing)}`);
        }
        const mirrorStatus = await cdp.navigate(COMPENDIUM_MIRROR_PATH);
        assert.equal(mirrorStatus, 200, `Expected HTTP 200 on mirror ${COMPENDIUM_MIRROR_PATH}`);
        const mirrorMissing = await cdp.js(`(${JSON.stringify(REQUIRED_DOM_IDS)}).filter(id => !document.getElementById(id))`);
        assert.deepEqual(mirrorMissing, [], `Mirror HTML missing IDs: ${JSON.stringify(mirrorMissing)}`);
        const mirrorHook = await cdp.js('typeof window.__compendium3d');
        assert.equal(mirrorHook, 'function', 'Root mirror must expose window.__compendium3d');
    });

    // Return to primary path for 1A.6 - 1A.10 and Group 1B
    await cdp.navigate(COMPENDIUM_PATH);

    const has3dEngine = await cdp.js(`typeof window.__compendium3d === 'function'`);
    let singletonStageReady = false;

    await check('1A.6-10 Singleton WebGL canvas mounts with geometry, GLB models, aspect ratio 360/205, contextLostCount === 0', async () => {
        assert(has3dEngine, 'window.__compendium3d diagnostic hook missing');
        await launchDeckFromHub(cdp, 'part1');
        await waitForScenarioMounted(cdp, 'p1_1');
        const info = await cdp.js(`(() => {
            const canvases = document.querySelectorAll('#svg-canvas-container canvas');
            window.__testCanvas0 = canvases[0] || null;
            const wrapper = document.getElementById('svg-stage-wrapper').getBoundingClientRect();
            const diag = window.__compendium3d();
            return {
                canvasCount: canvases.length,
                canvasW: canvases[0]?.width || 0,
                canvasH: canvases[0]?.height || 0,
                wrapperW: wrapper.width,
                wrapperH: wrapper.height,
                diag
            };
        })()`);
        assert.equal(info.canvasCount, 1, `Expected exactly 1 canvas in #svg-canvas-container, got ${info.canvasCount}`);
        assert(info.canvasW > 0 && info.canvasH > 0, `Canvas dimensions must be > 0, got ${info.canvasW}x${info.canvasH}`);
        const ratio = info.wrapperW / info.wrapperH;
        assert(Math.abs(ratio - 360 / 205) < 0.05, `Stage aspect ratio ${ratio.toFixed(3)} deviates from 360/205`);
        assert.equal(info.diag.hasCanvas, true, 'diag.hasCanvas must be true');
        assert(info.diag.triangles > 0, `diag.triangles must be > 0, got ${info.diag.triangles}`);
        assert(info.diag.calls > 0, `diag.calls must be > 0, got ${info.diag.calls}`);
        const models = info.diag.loadedModels ?? info.diag.loadedGlbs ?? [];
        assert.equal(models.length, 22, `diag.loadedModels expected 22, got ${models.length}`);
        assert.equal(info.diag.contextLostCount, 0, 'diag.contextLostCount must be 0');
        singletonStageReady = true;
    });

    if (!singletonStageReady) {
        await check('1B All 20 scenarios Pass A + Pass B (requires working WebGL stage & __compendium3d)', async () => {
            assert.fail('Skipped Pass A/B across 20 scenarios because 3D stage / window.__compendium3d failed to mount');
        });
    } else {
        const passAPngs = new Map();

        // Pass A: All 20 scenarios choosing Option A
        for (const scen of SCENARIOS) {
            await check(`1B [Pass A] ${scen.id} (${scen.title}) metadata, 3D mount, setup & Option A outcome`, async () => {
                if (scen.id === 'p2_1') {
                    await launchDeckFromHub(cdp, 'part2');
                }
                await waitForScenarioMounted(cdp, scen.id);

                const setupState = await cdp.js(`(() => {
                    const dots = [...document.querySelectorAll('#step-dots-container button')];
                    const activeIdx = dots.findIndex(d => d.getAttribute('aria-current') === 'step');
                    const btns = [...document.querySelectorAll('#choices-grid button')];
                    const canvasList = document.querySelectorAll('#svg-canvas-container canvas');
                    return {
                        code: document.getElementById('case-code-badge').textContent.trim(),
                        author: document.getElementById('case-author-badge').textContent.trim(),
                        title: document.getElementById('case-title').textContent.trim(),
                        setup: document.getElementById('case-setup').textContent.trim(),
                        briefing: document.getElementById('briefing-content').textContent.trim(),
                        dotCount: dots.length,
                        activeIdx,
                        sameCanvas: canvasList.length === 1 && canvasList[0] === window.__testCanvas0,
                        diag: window.__compendium3d(),
                        status: document.getElementById('scene-status').textContent.trim(),
                        replayDisabled: document.getElementById('replay-action').disabled,
                        debriefHidden: document.getElementById('debrief-panel').classList.contains('hidden'),
                        btnCount: btns.length,
                        btnsEnabled: btns.every(b => !b.disabled),
                        btnsUnpressed: btns.every(b => b.getAttribute('aria-pressed') === 'false')
                    };
                })()`);

                assert.equal(setupState.code, scen.code);
                assert.equal(setupState.author, scen.author);
                assert.equal(setupState.title, scen.title);
                assert.equal(setupState.setup, scen.setup);
                assert.equal(setupState.briefing, scen.briefing);
                assert.equal(setupState.dotCount, 10);
                assert.equal(setupState.activeIdx, scen.index);
                assert.equal(setupState.sameCanvas, true, 'Singleton <canvas> identity must remain preserved');
                assert.equal(setupState.diag.hasCanvas, true);
                assert.equal(setupState.diag.activeScenario, scen.id);
                assert(setupState.diag.triangles > 0, `triangles <= 0 on ${scen.id}`);
                assert(setupState.diag.calls > 0, `calls <= 0 on ${scen.id}`);
                assert.equal(setupState.diag.contextLostCount, 0);
                const models = setupState.diag.loadedModels ?? setupState.diag.loadedGlbs ?? [];
                assert.equal(models.length, 22, `loadedModels expected 22 on ${scen.id}, got ${models.length}`);
                assert.equal(setupState.status, 'Choose an action to see what happens.');
                assert.equal(setupState.replayDisabled, true);
                assert.equal(setupState.debriefHidden, true);
                assert.equal(setupState.btnCount, 2);
                assert.equal(setupState.btnsEnabled, true);
                assert.equal(setupState.btnsUnpressed, true);

                const pngSetup = await cdp.captureStageCanvasPng();
                await clickChoiceAndWait(cdp, 0, true);

                const afterA = await cdp.js(`({
                    diag: window.__compendium3d(),
                    status: document.getElementById('scene-status').textContent.trim(),
                    replayDisabled: document.getElementById('replay-action').disabled,
                    debriefHidden: document.getElementById('debrief-panel').classList.contains('hidden'),
                    pill: document.getElementById('user-selected-pill').textContent.trim(),
                    pollA: document.getElementById('poll-label-a').textContent.trim(),
                    pollB: document.getElementById('poll-label-b').textContent.trim(),
                    analysis: document.getElementById('debrief-analysis-text').textContent.trim(),
                    deltaCount: document.getElementById('delta-badges-row').children.length,
                    btn0Pressed: document.querySelectorAll('#choices-grid button')[0].getAttribute('aria-pressed')
                })`);

                assert.equal(afterA.diag.progress, 1);
                assert.equal(afterA.status, scen.outcomeA);
                assert.equal(afterA.replayDisabled, false);
                assert.equal(afterA.debriefHidden, false);
                assert.equal(afterA.pill, 'You chose A');
                assert.equal(afterA.pollA, `[A] ${scen.pollA}%`);
                assert.equal(afterA.pollB, `[B] ${scen.pollB}%`);
                assert.equal(afterA.analysis, scen.analysisA);
                assert(afterA.deltaCount > 0, 'Delta badges row must be non-empty');
                assert.equal(afterA.btn0Pressed, 'true');

                const pngA = await cdp.captureStageCanvasPng();
                assert(pngA.length > 2000, `Option A PNG suspiciously small (${pngA.length} bytes)`);
                assert(Buffer.compare(pngSetup, pngA) !== 0, `${scen.id}: Option A canvas identical to Setup`);
                passAPngs.set(scen.id, pngA);

                if (scen.index < 9) {
                    await cdp.js(`document.getElementById('btn-next-case').click()`);
                } else if (scen.id === 'p1_10') {
                    await cdp.js(`document.getElementById('dock-hub').click()`);
                    await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
                }
            });
        }

        // Pass B: Reset via UI, then step through all 20 scenarios choosing Option B
        await resetViaHub(cdp);
        await launchDeckFromHub(cdp, 'part1');

        for (const scen of SCENARIOS) {
            await check(`1B [Pass B] ${scen.id} (${scen.title}) Option B outcome & distinct canvas vs Option A`, async () => {
                if (scen.id === 'p2_1') {
                    await launchDeckFromHub(cdp, 'part2');
                }
                await waitForScenarioMounted(cdp, scen.id);
                await clickChoiceAndWait(cdp, 1, false);

                const afterB = await cdp.js(`({
                    diag: window.__compendium3d(),
                    status: document.getElementById('scene-status').textContent.trim(),
                    replayDisabled: document.getElementById('replay-action').disabled,
                    debriefHidden: document.getElementById('debrief-panel').classList.contains('hidden'),
                    pill: document.getElementById('user-selected-pill').textContent.trim(),
                    analysis: document.getElementById('debrief-analysis-text').textContent.trim(),
                    btn1Pressed: document.querySelectorAll('#choices-grid button')[1].getAttribute('aria-pressed'),
                    sameCanvas: document.querySelectorAll('#svg-canvas-container canvas')[0] === window.__testCanvas0
                })`);

                assert.equal(afterB.sameCanvas, true);
                assert.equal(afterB.diag.progress, 1);
                assert.equal(afterB.diag.contextLostCount, 0);
                assert.equal(afterB.status, scen.outcomeB);
                assert.equal(afterB.replayDisabled, false);
                assert.equal(afterB.debriefHidden, false);
                assert.equal(afterB.pill, 'You chose B');
                assert.equal(afterB.analysis, scen.analysisB);
                assert.equal(afterB.btn1Pressed, 'true');

                const pngB = await cdp.captureStageCanvasPng();
                assert(pngB.length > 2000, `Option B PNG suspiciously small (${pngB.length} bytes)`);
                const pngA = passAPngs.get(scen.id);
                if (pngA) {
                    assert(Buffer.compare(pngA, pngB) !== 0, `${scen.id}: Option A and Option B canvas renders are identical!`);
                }

                if (scen.index < 9) {
                    await cdp.js(`document.getElementById('btn-next-case').click()`);
                } else if (scen.id === 'p1_10') {
                    await cdp.js(`document.getElementById('dock-hub').click()`);
                    await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
                }
            });
        }

        await check('1A.6b All observed .glb payloads return HTTP 200 and valid glTF 2.0 binary header (0x46546c67)', async () => {
            await verifyGlbUrlsOverHttp(cdp.gate.observedGlbUrls);
        });
    }

    // Group 1D: Core UI Controls Coverage
    await check('1D.1 Hub launch buttons open part1 & part2 at index 0', async () => {
        await cdp.navigate(COMPENDIUM_PATH);
        await launchDeckFromHub(cdp, 'part1');
        assert.equal(await cdp.js(`document.getElementById('case-code-badge').textContent.trim()`), 'CASE 01 // 1967');
        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
        await launchDeckFromHub(cdp, 'part2');
        assert.equal(await cdp.js(`document.getElementById('case-code-badge').textContent.trim()`), 'SOCIAL 01 // FLOOR 07');
    });

    await check('1D.2 Briefing toggle opens/closes #briefing-content and flips chevron', async () => {
        const before = await cdp.js(`({
            hidden: document.getElementById('briefing-content').classList.contains('hidden'),
            chevron: document.getElementById('briefing-chevron').textContent.trim()
        })`);
        assert.equal(before.hidden, true);
        assert.equal(before.chevron, '▼');
        await cdp.js(`document.querySelector('button[onclick="app.toggleBriefing()"]').click()`);
        const openState = await cdp.js(`({
            hidden: document.getElementById('briefing-content').classList.contains('hidden'),
            chevron: document.getElementById('briefing-chevron').textContent.trim()
        })`);
        assert.equal(openState.hidden, false);
        assert.equal(openState.chevron, '▲');
        await cdp.js(`document.querySelector('button[onclick="app.toggleBriefing()"]').click()`);
        assert.equal(await cdp.js(`document.getElementById('briefing-chevron').textContent.trim()`), '▼');
    });

    await check('1D.3 Audio toggle flips #audio-label and #audio-dot class cleanly', async () => {
        assert.equal(await cdp.js(`document.getElementById('audio-label').textContent.trim()`), 'Sound on');
        await cdp.js(`document.getElementById('audio-toggle-btn').click()`);
        const muted = await cdp.js(`({
            label: document.getElementById('audio-label').textContent.trim(),
            dotClass: document.getElementById('audio-dot').className
        })`);
        assert.equal(muted.label, 'Sound off');
        assert(muted.dotClass.includes('bg-rust'));
        await cdp.js(`document.getElementById('audio-toggle-btn').click()`);
        assert.equal(await cdp.js(`document.getElementById('audio-label').textContent.trim()`), 'Sound on');
    });

    await check('1D.4 Scenario Picker Modal lists 10 items, jumps to index, and closes on [ ESC ]', async () => {
        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
        await cdp.js(`document.querySelector('button[onclick="app.openScenarioPicker(\\'part1\\')"]').click()`);
        await cdp.until(`!document.getElementById('modal-picker').classList.contains('hidden')`);
        const count = await cdp.js(`document.querySelectorAll('#picker-list button').length`);
        assert.equal(count, 10);
        // Close with [ ESC ] button first
        await cdp.js(`document.querySelector('button[onclick="app.closeScenarioPicker()"]').click()`);
        assert.equal(await cdp.js(`document.getElementById('modal-picker').classList.contains('hidden')`), true);
        // Re-open and jump to index 4 (p1_5)
        await cdp.js(`document.querySelector('button[onclick="app.openScenarioPicker(\\'part1\\')"]').click()`);
        await cdp.js(`document.querySelectorAll('#picker-list button')[4].click()`);
        await cdp.until(`!document.getElementById('view-stage').classList.contains('hidden')`);
        assert.equal(await cdp.js(`document.getElementById('case-code-badge').textContent.trim()`), 'CASE 05 // 1950');
    });

    await check('1D.5 Dossier renders Radar SVG, 4 metric bars, log list, and copy button', async () => {
        await cdp.js(`document.getElementById('dock-dossier').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);
        const dInfo = await cdp.js(`({
            hasSvg: !!document.querySelector('#radar-svg-container svg'),
            metricBars: document.getElementById('dossier-metrics-list').children.length,
            hasLog: !!document.getElementById('dossier-log-list'),
            hasCopyBtn: !!document.getElementById('copy-report-btn')
        })`);
        assert.equal(dInfo.hasSvg, true);
        assert.equal(dInfo.metricBars, 4);
        assert.equal(dInfo.hasLog, true);
        assert.equal(dInfo.hasCopyBtn, true);
    });

    await check('1.Gate Global error gate (exceptions, network, HTTP >= 400, WebGL/context loss)', async () => {
        await cdp.assertGlobalErrorGate('Tier 1');
    });

    runner.printSummary();
    return runner.results;
}

// ============================================================================
// TIER 2 — BOUNDARY & CORNER CASES
// ============================================================================

async function runTier2(cdp) {
    const runner = makeRunner('Tier 2');
    const { check } = runner;
    cdp.gate.reset();
    await cdp.setViewport(1440, 900, false);
    await cdp.navigate(COMPENDIUM_PATH);

    // 1. Empty Dossier
    await check('2.1 Empty dossier state at 0/20', async () => {
        await cdp.js(`document.querySelector('button[onclick="app.openDossier()"]').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);
        const empty = await cdp.js(`({
            name: document.getElementById('dossier-archetype-name').textContent.trim(),
            stat: document.getElementById('dossier-completion-stat').textContent.trim(),
            log: document.getElementById('dossier-log-list').textContent.trim(),
            polyPts: document.querySelector('#radar-svg-container svg polygon')?.getAttribute('points') || ''
        })`);
        assert.equal(empty.name, 'Undiagnosed Subject (Baseline)');
        assert.equal(empty.stat, '0 OF 20 LOGGED');
        assert(empty.log.includes('No dilemmas adjudicated yet'));
        assert.equal(empty.polyPts, '100,66 134,100 100,134 66,100');
    });

    // 2. Rapid double-click lock
    await check('2.2 Rapid double-click lock prevents overwrite during animation', async () => {
        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
        await launchDeckFromHub(cdp, 'part1');
        await waitForScenarioMounted(cdp, 'p1_1');
        await cdp.js(`window.__testCanvasTier2 = document.querySelector('#svg-canvas-container canvas')`);

        await cdp.js(`document.querySelectorAll('#choices-grid button')[0].click()`);
        await cdp.delay(30);
        const mid = await cdp.js(`(() => {
            const btns = [...document.querySelectorAll('#choices-grid button')];
            const replay = document.getElementById('replay-action');
            btns[1].click();
            replay.click();
            return {
                b0Disabled: btns[0].disabled,
                b1Disabled: btns[1].disabled,
                replayDisabled: replay.disabled,
                ariaBusy: document.getElementById('svg-stage-wrapper').getAttribute('aria-busy')
            };
        })()`);
        assert.equal(mid.b0Disabled, true);
        assert.equal(mid.b1Disabled, true);
        assert.equal(mid.replayDisabled, true);
        assert.equal(mid.ariaBusy, 'true');

        await cdp.until(`!document.getElementById('debrief-panel').classList.contains('hidden') && document.getElementById('svg-stage-wrapper').getAttribute('aria-busy') === 'false'`);
        const end = await cdp.js(`({
            pill: document.getElementById('user-selected-pill').textContent.trim(),
            badge: document.getElementById('answered-count-badge').textContent.trim()
        })`);
        assert.equal(end.pill, 'You chose A');
        assert.equal(end.badge, '1/20');
    });

    // 3. Replay clean re-run
    await check('2.3 Replay re-runs animation cleanly without double-counting telemetry', async () => {
        const before = await cdp.js(`({
            util: document.getElementById('hud-val-util').textContent.trim(),
            badge: document.getElementById('answered-count-badge').textContent.trim()
        })`);
        await cdp.js(`document.getElementById('replay-action').click()`);
        await cdp.delay(30);
        const during = await cdp.js(`({
            debriefHidden: document.getElementById('debrief-panel').classList.contains('hidden'),
            replayDisabled: document.getElementById('replay-action').disabled,
            ariaBusy: document.getElementById('svg-stage-wrapper').getAttribute('aria-busy'),
            status: document.getElementById('scene-status').textContent.trim()
        })`);
        assert.equal(during.debriefHidden, true);
        assert.equal(during.replayDisabled, true);
        assert.equal(during.ariaBusy, 'true');
        assert(during.status.endsWith('…'));

        await cdp.until(`!document.getElementById('debrief-panel').classList.contains('hidden') && document.getElementById('svg-stage-wrapper').getAttribute('aria-busy') === 'false'`);
        const after = await cdp.js(`({
            status: document.getElementById('scene-status').textContent.trim(),
            replayDisabled: document.getElementById('replay-action').disabled,
            util: document.getElementById('hud-val-util').textContent.trim(),
            badge: document.getElementById('answered-count-badge').textContent.trim(),
            sameCanvas: document.querySelector('#svg-canvas-container canvas') === window.__testCanvasTier2,
            contextLostCount: window.__compendium3d().contextLostCount
        })`);
        assert.equal(after.status, SCENARIO_BY_ID.p1_1.outcomeA);
        assert.equal(after.replayDisabled, false);
        assert.equal(after.util, before.util);
        assert.equal(after.badge, before.badge);
        assert.equal(after.sameCanvas, true);
        assert.equal(after.contextLostCount, 0);
    });

    // 4. Revisit answered scenario without WebGL context leaks
    await check('2.4 Revisit answered scenario restores final 3D state without context leaks', async () => {
        // Answer p1_4 Option B
        await jumpToScenarioStep(cdp, 'part1', 3);
        await waitForScenarioMounted(cdp, 'p1_4');
        await clickChoiceAndWait(cdp, 1, false);
        // Visit p1_8 then Hub then back to p1_1
        await jumpToScenarioStep(cdp, 'part1', 7);
        await waitForScenarioMounted(cdp, 'p1_8');
        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
        await jumpToScenarioStep(cdp, 'part1', 0);
        await waitForScenarioMounted(cdp, 'p1_1');

        const restored = await cdp.js(`({
            status: document.getElementById('scene-status').textContent.trim(),
            debriefHidden: document.getElementById('debrief-panel').classList.contains('hidden'),
            replayDisabled: document.getElementById('replay-action').disabled,
            btn0Pressed: document.querySelectorAll('#choices-grid button')[0].getAttribute('aria-pressed'),
            canvasCount: document.querySelectorAll('#svg-canvas-container canvas').length,
            sameCanvas: document.querySelector('#svg-canvas-container canvas') === window.__testCanvasTier2,
            diag: window.__compendium3d()
        })`);
        assert.equal(restored.status, SCENARIO_BY_ID.p1_1.outcomeA);
        assert.equal(restored.debriefHidden, false);
        assert.equal(restored.replayDisabled, false);
        assert.equal(restored.btn0Pressed, 'true');
        assert.equal(restored.canvasCount, 1);
        assert.equal(restored.sameCanvas, true);
        assert.equal(restored.diag.progress, 1);
        assert.equal(restored.diag.contextLostCount, 0);
        assert(restored.diag.triangles > 0);
    });

    // 5. Reset & Telemetry [5, 98] Clamping (Upper + Lower bounds)
    await check('2.5 Reset Dossier restores baseline 0/20 and 50% HUD values', async () => {
        await resetViaHub(cdp);
        const base = await cdp.js(`({
            badge: document.getElementById('answered-count-badge').textContent.trim(),
            p1: document.getElementById('deck1-progress-pill').textContent.trim(),
            p2: document.getElementById('deck2-progress-pill').textContent.trim(),
            arch: document.getElementById('hub-current-archetype').textContent.trim(),
            util: document.getElementById('hud-val-util').textContent.trim(),
            deon: document.getElementById('hud-val-deon').textContent.trim(),
            neur: document.getElementById('hud-val-neur').textContent.trim(),
            absu: document.getElementById('hud-val-absu').textContent.trim()
        })`);
        assert.equal(base.badge, '0/20');
        assert.equal(base.p1, '0 / 10 COMPLETED');
        assert.equal(base.p2, '0 / 10 COMPLETED');
        assert.equal(base.arch, 'UNDIAGNOSED SUBJECT (BASELINE)');
        assert.equal(base.util, '50%');
        assert.equal(base.deon, '50%');
        assert.equal(base.neur, '50%');
        assert.equal(base.absu, '50%');
    });

    await check('2.6 Telemetry lower-bound [5] clamping for KANT and UTIL', async () => {
        // Enable reduced motion briefly inside this check to traverse rapidly? Wait: test reduced motion separately in 2.9,
        // or answer minimal subset: p1_2 A (-18 deon), p1_4 A (-22 deon), p1_8 A (-20 deon), p1_9 B (-18 deon) -> raw deon = -28 -> 5%!
        await launchDeckFromHub(cdp, 'part1');
        for (const [idx, choiceIdx] of [[1, 0], [3, 0], [7, 0], [8, 1]]) {
            await jumpToScenarioStep(cdp, 'part1', idx);
            await waitForScenarioMounted(cdp, `p1_${idx + 1}`);
            await clickChoiceAndWait(cdp, choiceIdx, false);
        }
        const deonLow = await cdp.js(`({
            val: document.getElementById('hud-val-deon').textContent.trim(),
            width: document.getElementById('hud-bar-deon').style.width
        })`);
        assert.equal(deonLow.val, '5%');
        assert.equal(deonLow.width, '5%');

        // Lower-bound UTIL: reset, then Option B on p1_1..p1_6, p1_8, p1_9 -> raw util = 50 - 12 - 10 - 18 - 12 - 6 - 14 - 16 - 8 = -46 -> 5%
        await resetViaHub(cdp);
        await launchDeckFromHub(cdp, 'part1');
        for (const idx of [0, 1, 2, 3, 4, 5, 7, 8]) {
            await jumpToScenarioStep(cdp, 'part1', idx);
            await waitForScenarioMounted(cdp, `p1_${idx + 1}`);
            await clickChoiceAndWait(cdp, 1, false);
        }
        const utilLow = await cdp.js(`({
            val: document.getElementById('hud-val-util').textContent.trim(),
            width: document.getElementById('hud-bar-util').style.width
        })`);
        assert.equal(utilLow.val, '5%');
        assert.equal(utilLow.width, '5%');
    });

    await check('2.7 Telemetry upper-bound [98] clamping and valid finite Radar SVG coordinates', async () => {
        await resetViaHub(cdp);
        await launchDeckFromHub(cdp, 'part1');
        // Play all 20 Option A via UI
        for (const scen of SCENARIOS) {
            if (scen.id === 'p2_1') {
                await launchDeckFromHub(cdp, 'part2');
            }
            await waitForScenarioMounted(cdp, scen.id);
            await clickChoiceAndWait(cdp, 0, false);
            if (scen.index < 9) {
                await cdp.js(`document.getElementById('btn-next-case').click()`);
            } else if (scen.id === 'p1_10') {
                await cdp.js(`document.getElementById('dock-hub').click()`);
                await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
            }
        }
        const upper = await cdp.js(`({
            util: document.getElementById('hud-val-util').textContent.trim(),
            utilW: document.getElementById('hud-bar-util').style.width,
            neur: document.getElementById('hud-val-neur').textContent.trim(),
            neurW: document.getElementById('hud-bar-neur').style.width,
            absu: document.getElementById('hud-val-absu').textContent.trim(),
            absuW: document.getElementById('hud-bar-absu').style.width
        })`);
        assert.equal(upper.util, '98%');
        assert.equal(upper.utilW, '98%');
        assert.equal(upper.neur, '98%');
        assert.equal(upper.neurW, '98%');
        assert.equal(upper.absu, '98%');
        assert.equal(upper.absuW, '98%');

        await cdp.js(`document.getElementById('dock-dossier').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);
        const ptsStr = await cdp.js(`document.querySelector('#radar-svg-container svg polygon').getAttribute('points')`);
        const coords = ptsStr.trim().split(/[\s,]+/).map(Number);
        assert.equal(coords.length, 8);
        for (const n of coords) {
            assert(Number.isFinite(n) && n >= 0 && n <= 200, `Radar coordinate out of [0,200]: ${n}`);
        }
    });

    // 6. Responsive boundary widths (1440x900, 390x844, 360x740)
    await check('2.8 Responsive zero-overflow & 360/205 stage aspect ratio at 1440x900, 390x844, 360x740', async () => {
        try {
            for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true], [360, 740, true]]) {
                await cdp.setViewport(w, h, mobile);

                // Hub check
                await cdp.js(`document.getElementById('dock-hub').click()`);
                await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
                await assertNoHorizontalOverflow(cdp, `${w}x${h} Hub`);

                // Picker Modal check
                await cdp.js(`document.querySelector('button[onclick="app.openScenarioPicker(\\'part1\\')"]').click()`);
                await cdp.until(`!document.getElementById('modal-picker').classList.contains('hidden')`);
                await assertNoHorizontalOverflow(cdp, `${w}x${h} Picker Modal`);
                await cdp.js(`document.querySelector('button[onclick="app.closeScenarioPicker()"]').click()`);

                // Stage p1_1 and p2_4 checks
                for (const [deckKey, idx, scenId] of [['part1', 0, 'p1_1'], ['part2', 3, 'p2_4']]) {
                    await jumpToScenarioStep(cdp, deckKey, idx);
                    await waitForScenarioMounted(cdp, scenId);
                    await assertNoHorizontalOverflow(cdp, `${w}x${h} Stage ${scenId}`);
                    const stageCheck = await cdp.js(`(() => {
                        const wRect = document.getElementById('svg-stage-wrapper').getBoundingClientRect();
                        const cRect = document.querySelector('#svg-canvas-container canvas').getBoundingClientRect();
                        const wrap = { width: wRect.width, height: wRect.height };
                        const canv = { width: cRect.width, height: cRect.height };
                        const dots = [...document.querySelectorAll('#step-dots-container button')];
                        const visibleDots = dots.filter(d => d.getBoundingClientRect().width > 0).length;
                        return { wrap, canv, visibleDots };
                    })()`);
                    assert(stageCheck.wrap.width > 0 && stageCheck.wrap.height > 0);
                    const ratio = stageCheck.wrap.width / stageCheck.wrap.height;
                    assert(Math.abs(ratio - 360 / 205) < 0.05, `${w}x${h} ${scenId} aspect ratio ${ratio.toFixed(3)} != 360/205`);
                    assert(stageCheck.canv.width <= stageCheck.wrap.width + 1, `${w}x${h} ${scenId} canvas overflows wrapper`);
                    assert.equal(stageCheck.visibleDots, 10, `${w}x${h} ${scenId} expected 10 visible step dots`);
                }

                // Dossier check
                await cdp.js(`document.getElementById('dock-dossier').click()`);
                await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);
                await assertNoHorizontalOverflow(cdp, `${w}x${h} Dossier`);
            }
        } finally {
            await cdp.setViewport(1440, 900, false);
        }
    });

    // 7. prefers-reduced-motion: reduce
    await check('2.9 prefers-reduced-motion: reduce completes immediately (<250ms) with animationName === none', async () => {
        await resetViaHub(cdp);
        try {
            await cdp.call('Emulation.setEmulatedMedia', {
                features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
            });
            await cdp.delay(50);

            const animName = await cdp.js(`getComputedStyle(document.querySelector('.animate-card')).animationName`);
            assert.equal(animName, 'none', `Expected animationName === 'none', got '${animName}'`);

            await launchDeckFromHub(cdp, 'part1');
            await jumpToScenarioStep(cdp, 'part1', 5); // p1_6
            await waitForScenarioMounted(cdp, 'p1_6');

            const t0 = Date.now();
            await cdp.js(`document.querySelectorAll('#choices-grid button')[0].click()`);
            await cdp.until(`!document.getElementById('debrief-panel').classList.contains('hidden') && window.__compendium3d().progress === 1`, 5000, 10);
            const elapsed = Date.now() - t0;

            assert(elapsed < 250, `Reduced-motion completion took ${elapsed}ms (expected < 250ms)`);
            assert.equal(await cdp.js(`document.getElementById('scene-status').textContent.trim()`), SCENARIO_BY_ID.p1_6.outcomeA);
            assert((await cdp.js(`window.__compendium3d().triangles`)) > 0);
        } finally {
            await cdp.call('Emulation.setEmulatedMedia', { features: [] });
        }
    });

    await check('2.Gate Global error gate', async () => {
        await cdp.assertGlobalErrorGate('Tier 2');
    });

    runner.printSummary();
    return runner.results;
}

// ============================================================================
// TIER 3 — CROSS-FEATURE PAIRWISE COMBINATIONS
// ============================================================================

async function runTier3(cdp) {
    const runner = makeRunner('Tier 3');
    const { check } = runner;
    cdp.gate.reset();
    await cdp.setViewport(1440, 900, false);
    await cdp.navigate(COMPENDIUM_PATH);

    // 1. Deck switching preserving indices & answers
    await check('3.1 Deck switching (part1 <-> part2) preserves indices and answered final states', async () => {
        await launchDeckFromHub(cdp, 'part1');
        await waitForScenarioMounted(cdp, 'p1_1');
        await clickChoiceAndWait(cdp, 0, false); // p1_1 Option A
        await jumpToScenarioStep(cdp, 'part1', 2); // p1_3
        await waitForScenarioMounted(cdp, 'p1_3');
        await clickChoiceAndWait(cdp, 1, false); // p1_3 Option B

        await launchDeckFromHub(cdp, 'part2');
        await waitForScenarioMounted(cdp, 'p2_1');
        await clickChoiceAndWait(cdp, 0, false); // p2_1 Option A
        await jumpToScenarioStep(cdp, 'part2', 3); // p2_4
        await waitForScenarioMounted(cdp, 'p2_4');
        await clickChoiceAndWait(cdp, 1, false); // p2_4 Option B

        // Switch via dock back to part1 -> must restore p1_3 Option B
        await cdp.js(`document.getElementById('dock-part1').click()`);
        await waitForScenarioMounted(cdp, 'p1_3');
        assert.equal(await cdp.js(`document.getElementById('case-code-badge').textContent.trim()`), SCENARIO_BY_ID.p1_3.code);
        assert.equal(await cdp.js(`document.getElementById('scene-status').textContent.trim()`), SCENARIO_BY_ID.p1_3.outcomeB);
        assert.equal(await cdp.js(`document.getElementById('user-selected-pill').textContent.trim()`), 'You chose B');

        // Switch via dock back to part2 -> must restore p2_4 Option B
        await cdp.js(`document.getElementById('dock-part2').click()`);
        await waitForScenarioMounted(cdp, 'p2_4');
        assert.equal(await cdp.js(`document.getElementById('case-code-badge').textContent.trim()`), SCENARIO_BY_ID.p2_4.code);
        assert.equal(await cdp.js(`document.getElementById('scene-status').textContent.trim()`), SCENARIO_BY_ID.p2_4.outcomeB);
        assert.equal(await cdp.js(`document.getElementById('user-selected-pill').textContent.trim()`), 'You chose B');

        assert.equal(await cdp.js(`document.getElementById('answered-count-badge').textContent.trim()`), '4/20');
        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
        assert.equal(await cdp.js(`document.getElementById('deck1-progress-pill').textContent.trim()`), '2 / 10 COMPLETED');
        assert.equal(await cdp.js(`document.getElementById('deck2-progress-pill').textContent.trim()`), '2 / 10 COMPLETED');
    });

    // 2. Briefing toggle persistence across navigation
    await check('3.2 Briefing toggle persists open/closed across next, step dot, and deck switches', async () => {
        await launchDeckFromHub(cdp, 'part1');
        await jumpToScenarioStep(cdp, 'part1', 0);
        await waitForScenarioMounted(cdp, 'p1_1');

        await cdp.js(`document.querySelector('button[onclick="app.toggleBriefing()"]').click()`);
        assert.equal(await cdp.js(`document.getElementById('briefing-chevron').textContent.trim()`), '▲');
        assert.equal(await cdp.js(`document.getElementById('briefing-content').classList.contains('hidden')`), false);

        await cdp.js(`document.getElementById('btn-next-case').click()`);
        await waitForScenarioMounted(cdp, 'p1_2');
        assert.equal(await cdp.js(`document.getElementById('briefing-content').classList.contains('hidden')`), false);
        assert.equal(await cdp.js(`document.getElementById('briefing-content').textContent.trim()`), SCENARIO_BY_ID.p1_2.briefing);

        await jumpToScenarioStep(cdp, 'part1', 4);
        await waitForScenarioMounted(cdp, 'p1_5');
        assert.equal(await cdp.js(`document.getElementById('briefing-content').textContent.trim()`), SCENARIO_BY_ID.p1_5.briefing);

        await cdp.js(`document.getElementById('dock-part2').click()`);
        await waitForScenarioMounted(cdp, 'p2_4');
        assert.equal(await cdp.js(`document.getElementById('briefing-content').classList.contains('hidden')`), false);
        assert.equal(await cdp.js(`document.getElementById('briefing-content').textContent.trim()`), SCENARIO_BY_ID.p2_4.briefing);

        // Close briefing and confirm it stays closed
        await cdp.js(`document.querySelector('button[onclick="app.toggleBriefing()"]').click()`);
        assert.equal(await cdp.js(`document.getElementById('briefing-chevron').textContent.trim()`), '▼');
        await cdp.js(`document.getElementById('btn-next-case').click()`);
        await waitForScenarioMounted(cdp, 'p2_5');
        assert.equal(await cdp.js(`document.getElementById('briefing-content').classList.contains('hidden')`), true);
    });

    // 3. Scenario Picker Modal Jump + Replay + Dossier Update
    await check('3.3 Scenario Picker jump -> Option A -> Replay -> Picker badge LOGGED [A] -> Dossier log', async () => {
        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);

        await cdp.js(`document.querySelector('button[onclick="app.openScenarioPicker(\\'part1\\')"]').click()`);
        await cdp.until(`!document.getElementById('modal-picker').classList.contains('hidden')`);
        const rowTextBefore = await cdp.js(`document.querySelectorAll('#picker-list button')[6].textContent.trim()`);
        assert(rowTextBefore.includes('OPEN →'), `Expected p1_7 picker row to show OPEN ->, got: ${rowTextBefore}`);
        await cdp.js(`document.querySelectorAll('#picker-list button')[6].click()`);

        await waitForScenarioMounted(cdp, 'p1_7');
        assert.equal(await cdp.js(`document.getElementById('case-code-badge').textContent.trim()`), 'CASE 07 // 1974');
        await clickChoiceAndWait(cdp, 0, false);

        await cdp.js(`document.getElementById('replay-action').click()`);
        await cdp.until(`!document.getElementById('debrief-panel').classList.contains('hidden') && document.getElementById('svg-stage-wrapper').getAttribute('aria-busy') === 'false'`);
        assert.equal(await cdp.js(`document.getElementById('scene-status').textContent.trim()`), SCENARIO_BY_ID.p1_7.outcomeA);

        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
        await cdp.js(`document.querySelector('button[onclick="app.openScenarioPicker(\\'part1\\')"]').click()`);
        const rowTextAfter = await cdp.js(`document.querySelectorAll('#picker-list button')[6].textContent.trim()`);
        assert(rowTextAfter.includes('LOGGED [A]'), `Expected LOGGED [A], got: ${rowTextAfter}`);
        await cdp.js(`document.querySelector('button[onclick="app.closeScenarioPicker()"]').click()`);

        await cdp.js(`document.getElementById('dock-dossier').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);
        const logText = await cdp.js(`document.getElementById('dossier-log-list').textContent`);
        assert(logText.includes('The Experience Machine') && logText.includes('Switch [A]'));
    });

    // 4. Option A vs Option B Distinct Canvas Pixel Output across 14 representative scenarios
    await check('3.4 Setup vs Option A vs Option B produce distinct non-blank PNG buffers (>5000 bytes)', async () => {
        for (const id of TIER3_CANVAS_DIFF_IDS) {
            const scen = SCENARIO_BY_ID[id];
            // Clean session per scenario for deterministic Setup, Option A, Option B comparison
            await cdp.navigate(COMPENDIUM_PATH);
            await launchDeckFromHub(cdp, scen.deck);
            await jumpToScenarioStep(cdp, scen.deck, scen.index);
            await waitForScenarioMounted(cdp, id);
            const pngSetup = await cdp.captureStageCanvasPng();

            await clickChoiceAndWait(cdp, 0, false);
            const pngA = await cdp.captureStageCanvasPng();

            await resetViaHub(cdp);
            await launchDeckFromHub(cdp, scen.deck);
            await jumpToScenarioStep(cdp, scen.deck, scen.index);
            await waitForScenarioMounted(cdp, id);
            await clickChoiceAndWait(cdp, 1, false);
            const pngB = await cdp.captureStageCanvasPng();

            assert(pngSetup.length > 5000, `${id} Setup PNG too small (${pngSetup.length} bytes)`);
            assert(pngA.length > 5000, `${id} Option A PNG too small (${pngA.length} bytes)`);
            assert(pngB.length > 5000, `${id} Option B PNG too small (${pngB.length} bytes)`);
            assert(Buffer.compare(pngSetup, pngA) !== 0, `${id}: Setup == Option A pixels`);
            assert(Buffer.compare(pngSetup, pngB) !== 0, `${id}: Setup == Option B pixels`);
            assert(Buffer.compare(pngA, pngB) !== 0, `${id}: Option A == Option B pixels`);
        }
    });

    // 5. Audio Toggle + Choice Lock & Navigation
    await check('3.5 Audio toggle persists across choice locks, deck switch, and dossier', async () => {
        await cdp.navigate(COMPENDIUM_PATH);
        await cdp.js(`document.getElementById('audio-toggle-btn').click()`);
        assert.equal(await cdp.js(`document.getElementById('audio-label').textContent.trim()`), 'Sound off');
        assert(await cdp.js(`document.getElementById('audio-dot').className.includes('bg-rust')`));

        await launchDeckFromHub(cdp, 'part1');
        await waitForScenarioMounted(cdp, 'p1_1');
        await clickChoiceAndWait(cdp, 0, false);
        await launchDeckFromHub(cdp, 'part2');
        await waitForScenarioMounted(cdp, 'p2_1');
        await cdp.js(`document.getElementById('dock-dossier').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);
        assert.equal(await cdp.js(`document.getElementById('audio-label').textContent.trim()`), 'Sound off');

        await cdp.js(`document.getElementById('audio-toggle-btn').click()`);
        assert.equal(await cdp.js(`document.getElementById('audio-label').textContent.trim()`), 'Sound on');
        assert(await cdp.js(`document.getElementById('audio-dot').className.includes('bg-sage')`));
        await cdp.js(`document.getElementById('dock-part2').click()`);
        await waitForScenarioMounted(cdp, 'p2_1');
        await clickChoiceAndWait(cdp, 1, false);
    });

    // 6. Touch Swipe Gestures on 390x844
    await check('3.6 Touch swipe gestures on 390x844 (dx=30 no-op, dx=-180 next, dx=+180 prev)', async () => {
        try {
            await cdp.setViewport(390, 844, true);
            await cdp.call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
            await resetViaHub(cdp);
            await launchDeckFromHub(cdp, 'part1');
            await waitForScenarioMounted(cdp, 'p1_1');

            const rect = await cdp.js(`(() => {
                const el = document.getElementById('svg-stage-wrapper');
                el.scrollIntoView({ behavior: 'instant', block: 'center' });
                const r = el.getBoundingClientRect();
                return { left: r.left, right: r.right, top: r.top, width: r.width, height: r.height };
            })()`);
            const y = Math.round(rect.top + rect.height / 2);

            async function swipe(startX, endX) {
                await cdp.call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: startX, y, id: 1 }] });
                for (let i = 1; i <= 4; i++) {
                    await cdp.delay(20);
                    const x = Math.round(startX + ((endX - startX) * i) / 4);
                    await cdp.call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
                }
                await cdp.delay(20);
                await cdp.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                await cdp.delay(120);
            }

            // dx = -30 (sub-threshold, |diff| = 30 <= 50) -> remains p1_1
            const midX = Math.round(rect.left + rect.width / 2);
            await swipe(midX + 15, midX - 15);
            assert.equal(await cdp.js(`window.__compendium3d().activeScenario`), 'p1_1');

            // dx = -180 (swipe left -> nextScenario) -> advances to p1_2
            await swipe(Math.round(rect.right - 30), Math.round(rect.right - 210));
            await waitForScenarioMounted(cdp, 'p1_2');
            assert.equal(await cdp.js(`document.getElementById('case-title').textContent.trim()`), 'The Fat Man on the Footbridge');

            // dx = +180 (swipe right -> prevScenario) -> returns to p1_1
            await swipe(Math.round(rect.left + 30), Math.round(rect.left + 210));
            await waitForScenarioMounted(cdp, 'p1_1');
            assert.equal(await cdp.js(`window.__compendium3d().contextLostCount`), 0);
        } finally {
            await cdp.call('Emulation.setTouchEmulationEnabled', { enabled: false });
            await cdp.setViewport(1440, 900, false);
        }
    });

    await check('3.Gate Global error gate', async () => {
        await cdp.assertGlobalErrorGate('Tier 3');
    });

    runner.printSummary();
    return runner.results;
}

// ============================================================================
// TIER 4 — REAL-WORLD PLAYTHROUGHS
// ============================================================================

async function playSequence(cdp, choiceMap) {
    await launchDeckFromHub(cdp, 'part1');
    for (let i = 0; i < 10; i++) {
        const id = `p1_${i + 1}`;
        await waitForScenarioMounted(cdp, id);
        await clickChoiceAndWait(cdp, choiceMap[id] === 'A' ? 0 : 1, false);
        if (i < 9) {
            await cdp.js(`document.querySelector('#debrief-panel button[onclick="app.nextScenario()"]').click()`);
        }
    }
    // At p1_10, next label should say 'See your portrait'
    assert.equal(await cdp.js(`document.getElementById('next-btn-label').textContent.trim()`), 'See your portrait');
    await cdp.js(`document.querySelector('#debrief-panel button[onclick="app.nextScenario()"]').click()`);
    await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);

    await cdp.js(`document.getElementById('dock-hub').click()`);
    await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
    await launchDeckFromHub(cdp, 'part2');

    for (let i = 0; i < 10; i++) {
        const id = `p2_${i + 1}`;
        await waitForScenarioMounted(cdp, id);
        await clickChoiceAndWait(cdp, choiceMap[id] === 'A' ? 0 : 1, false);
        if (i < 9) {
            await cdp.js(`document.querySelector('#debrief-panel button[onclick="app.nextScenario()"]').click()`);
        }
    }
}

async function runTier4(cdp) {
    const runner = makeRunner('Tier 4');
    const { check } = runner;
    cdp.gate.reset();
    await cdp.setViewport(1440, 900, false);
    await cdp.navigate(COMPENDIUM_PATH);

    let polyPointsA = '';

    // Playthrough A: Utilitarian Path
    await check('4.1 Playthrough A: Full 20-Scenario Utilitarian Path -> Cold-Blooded Act Utilitarian', async () => {
        const utilChoices = {
            p1_1: 'A', p1_2: 'A', p1_3: 'A', p1_4: 'A', p1_5: 'A',
            p1_6: 'A', p1_7: 'A', p1_8: 'A', p1_9: 'A', p1_10: 'B',
            p2_1: 'B', p2_2: 'A', p2_3: 'B', p2_4: 'A', p2_5: 'A',
            p2_6: 'A', p2_7: 'A', p2_8: 'A', p2_9: 'B', p2_10: 'B'
        };
        await playSequence(cdp, utilChoices);
        await cdp.js(`document.querySelector('#debrief-panel button[onclick="app.nextScenario()"]').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);

        const dossier = await cdp.js(`({
            badge: document.getElementById('answered-count-badge').textContent.trim(),
            stat: document.getElementById('dossier-completion-stat').textContent.trim(),
            arch: document.getElementById('dossier-archetype-name').textContent.trim(),
            logLen: document.getElementById('dossier-log-list').children.length,
            polyPts: document.querySelector('#radar-svg-container svg polygon').getAttribute('points')
        })`);
        assert.equal(dossier.badge, '20/20');
        assert.equal(dossier.stat, '20 OF 20 LOGGED');
        assert.equal(dossier.arch, 'Cold-Blooded Act Utilitarian');
        assert.equal(dossier.logLen, 20);
        polyPointsA = dossier.polyPts;

        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
        assert.equal(await cdp.js(`document.getElementById('deck1-progress-pill').textContent.trim()`), '10 / 10 COMPLETED');
        assert.equal(await cdp.js(`document.getElementById('deck2-progress-pill').textContent.trim()`), '10 / 10 COMPLETED');
    });

    // Playthrough B: Deontological / Absurdist Path
    await check('4.2 Playthrough B: Full 20-Scenario Deontological/Absurdist Path -> distinct archetype & Radar SVG', async () => {
        await resetViaHub(cdp);
        const deonChoices = {
            p1_1: 'B', p1_2: 'B', p1_3: 'A', p1_4: 'B', p1_5: 'A',
            p1_6: 'B', p1_7: 'B', p1_8: 'B', p1_9: 'A', p1_10: 'A',
            p2_1: 'B', p2_2: 'B', p2_3: 'A', p2_4: 'B', p2_5: 'B',
            p2_6: 'B', p2_7: 'B', p2_8: 'B', p2_9: 'B', p2_10: 'A'
        };
        await playSequence(cdp, deonChoices);
        await cdp.js(`document.querySelector('#debrief-panel button[onclick="app.nextScenario()"]').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);

        const dossier = await cdp.js(`({
            stat: document.getElementById('dossier-completion-stat').textContent.trim(),
            arch: document.getElementById('dossier-archetype-name').textContent.trim(),
            polyPts: document.querySelector('#radar-svg-container svg polygon').getAttribute('points')
        })`);
        assert.equal(dossier.stat, '20 OF 20 LOGGED');
        assert(
            dossier.arch === 'Sovereign Kantian Deontologist' || dossier.arch === 'Lucid Camusian Absurdist',
            `Expected Kantian or Absurdist archetype, got '${dossier.arch}'`
        );
        assert.notEqual(dossier.polyPts, polyPointsA, 'Playthrough B radar polygon must differ from Playthrough A');
    });

    // Playthrough C: Mixed + Revisit + Replay + Radar SVG + Copy Report + Mobile overflow
    await check('4.3 Playthrough C: Mixed 20-scene run + Revisit + Replay + Radar SVG + Copy Report + 390x844 check', async () => {
        await cdp.navigate(COMPENDIUM_PATH);
        const mixedChoices = {};
        SCENARIOS.forEach((s, i) => {
            mixedChoices[s.id] = i % 2 === 0 ? 'A' : 'B';
        });
        await playSequence(cdp, mixedChoices);

        // Revisit p1_1 via step dot and confirm final state
        await jumpToScenarioStep(cdp, 'part1', 0);
        await waitForScenarioMounted(cdp, 'p1_1');
        assert.equal(await cdp.js(`document.getElementById('scene-status').textContent.trim()`), SCENARIO_BY_ID.p1_1.outcomeA);
        assert.equal(await cdp.js(`window.__compendium3d().progress`), 1);

        // Revisit p2_5 via Picker Modal and confirm final state
        await cdp.js(`document.getElementById('dock-hub').click()`);
        await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
        await cdp.js(`document.querySelector('button[onclick="app.openScenarioPicker(\\'part2\\')"]').click()`);
        await cdp.js(`document.querySelectorAll('#picker-list button')[4].click()`);
        await waitForScenarioMounted(cdp, 'p2_5');
        assert.equal(await cdp.js(`document.getElementById('scene-status').textContent.trim()`), SCENARIO_BY_ID.p2_5.outcomeA);

        // Replay p2_10 and click See your portrait
        await jumpToScenarioStep(cdp, 'part2', 9);
        await waitForScenarioMounted(cdp, 'p2_10');
        await cdp.js(`document.getElementById('replay-action').click()`);
        await cdp.until(`!document.getElementById('debrief-panel').classList.contains('hidden') && document.getElementById('svg-stage-wrapper').getAttribute('aria-busy') === 'false'`);
        await cdp.js(`document.querySelector('#debrief-panel button[onclick="app.nextScenario()"]').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);

        const svgCheck = await cdp.js(`(() => {
            const svg = document.querySelector('#radar-svg-container svg');
            const rings = [...svg.querySelectorAll('circle')].filter(c => c.getAttribute('cx') === '100' && c.getAttribute('cy') === '100');
            return {
                ringCount: rings.length,
                lineCount: svg.querySelectorAll('line').length,
                polyCount: svg.querySelectorAll('polygon').length,
                texts: [...svg.querySelectorAll('text')].map(t => t.textContent.trim()),
                logCount: document.getElementById('dossier-log-list').children.length
            };
        })()`);
        assert.equal(svgCheck.ringCount, 3);
        assert.equal(svgCheck.lineCount, 2);
        assert.equal(svgCheck.polyCount, 1);
        assert.deepEqual(svgCheck.texts, ['UTIL', 'KANT', 'NEUR', 'ABSU']);
        assert.equal(svgCheck.logCount, 20);

        // Observe copied transcript via execCommand wrapper without mutating app state
        await cdp.js(`(() => {
            const origExec = document.execCommand.bind(document);
            window.__capturedCopyText = '';
            document.execCommand = (cmd, ...rest) => {
                if (cmd === 'copy' && document.activeElement && 'value' in document.activeElement) {
                    window.__capturedCopyText = document.activeElement.value;
                }
                return origExec(cmd, ...rest);
            };
        })()`);
        await cdp.js(`document.getElementById('copy-report-btn').click()`);
        const copyRes = await cdp.js(`({
            btnText: document.getElementById('copy-report-btn').textContent.trim(),
            copied: window.__capturedCopyText
        })`);
        assert.equal(copyRes.btnText, '✓ CLINICAL TRANSCRIPT COPIED TO CLIPBOARD');
        assert(copyRes.copied.includes('=== The Existential Compendium ==='));
        assert(copyRes.copied.includes('CASES ADJUDICATED: 20 / 20'));
        assert(copyRes.copied.includes('METRICS:'));

        // Mobile 390x844 overflow check across Dossier, Stage, Hub
        await cdp.setViewport(390, 844, true);
        try {
            await assertNoHorizontalOverflow(cdp, 'Tier 4 390x844 Dossier');
            await cdp.js(`document.getElementById('dock-part1').click()`);
            await cdp.until(`!document.getElementById('view-stage').classList.contains('hidden')`);
            await assertNoHorizontalOverflow(cdp, 'Tier 4 390x844 Stage');
            await cdp.js(`document.getElementById('dock-hub').click()`);
            await cdp.until(`!document.getElementById('view-hub').classList.contains('hidden')`);
            await assertNoHorizontalOverflow(cdp, 'Tier 4 390x844 Hub');
        } finally {
            await cdp.setViewport(1440, 900, false);
        }
    });

    await check('4.Gate Global error gate', async () => {
        await cdp.assertGlobalErrorGate('Tier 4');
    });

    runner.printSummary();
    return runner.results;
}

// ============================================================================
// SCREENSHOT CAPTURE MODE (--screenshots=<dir>)
// ============================================================================

async function runScreenshotCapture(cdp, outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    cdp.gate.reset();

    const captures = [];
    async function saveViewportShot(fileName, meta) {
        await cdp.delay(150);
        const shot = await cdp.call('Page.captureScreenshot', { format: 'png' });
        const buf = Buffer.from(shot.data, 'base64');
        fs.writeFileSync(path.join(outDir, fileName), buf);
        const diag = await cdp.js(`typeof window.__compendium3d === 'function' ? window.__compendium3d() : {}`);
        const statusText = await cdp.js(`document.getElementById('scene-status')?.textContent.trim() || ''`);
        captures.push({
            file: fileName,
            scenarioId: meta.scenarioId || null,
            phase: meta.phase,
            viewport: meta.viewport,
            triangles: diag.triangles || 0,
            loadedModels: diag.loadedModels ?? diag.loadedGlbs ?? [],
            statusText,
            width: meta.width,
            height: meta.height
        });
    }

    // Desktop 1440x900
    await cdp.setViewport(1440, 900, false);
    await cdp.navigate(COMPENDIUM_PATH);
    await saveViewportShot('desktop-hub.png', { phase: 'hub', viewport: '1440x900', width: 1440, height: 900 });

    for (const id of REPRESENTATIVE_SCREENSHOT_IDS) {
        const scen = SCENARIO_BY_ID[id];
        await cdp.navigate(COMPENDIUM_PATH);
        await launchDeckFromHub(cdp, scen.deck);
        await jumpToScenarioStep(cdp, scen.deck, scen.index);
        await waitForScenarioMounted(cdp, id);
        await cdp.js(`document.getElementById('stage-card-border').scrollIntoView({ behavior: 'instant', block: 'start' })`);
        await saveViewportShot(`${id}-setup.png`, { scenarioId: id, phase: 'setup', viewport: '1440x900', width: 1440, height: 900 });

        await clickChoiceAndWait(cdp, 0, false);
        await cdp.js(`document.getElementById('stage-card-border').scrollIntoView({ behavior: 'instant', block: 'start' })`);
        await saveViewportShot(`${id}-optionA.png`, { scenarioId: id, phase: 'optionA', viewport: '1440x900', width: 1440, height: 900 });

        await resetViaHub(cdp);
        await launchDeckFromHub(cdp, scen.deck);
        await jumpToScenarioStep(cdp, scen.deck, scen.index);
        await waitForScenarioMounted(cdp, id);
        await clickChoiceAndWait(cdp, 1, false);
        await cdp.js(`document.getElementById('stage-card-border').scrollIntoView({ behavior: 'instant', block: 'start' })`);
        await saveViewportShot(`${id}-optionB.png`, { scenarioId: id, phase: 'optionB', viewport: '1440x900', width: 1440, height: 900 });
    }

    // Populate a few choices for a rich desktop-dossier capture
    await cdp.js(`document.getElementById('dock-dossier').click()`);
    await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);
    await saveViewportShot('desktop-dossier.png', { phase: 'dossier', viewport: '1440x900', width: 1440, height: 900 });

    // Mobile 390x844
    await cdp.setViewport(390, 844, true);
    await cdp.navigate(COMPENDIUM_PATH);
    await saveViewportShot('mobile-hub.png', { phase: 'hub', viewport: '390x844', width: 390, height: 844 });

    await launchDeckFromHub(cdp, 'part1');
    await waitForScenarioMounted(cdp, 'p1_1');
    await cdp.js(`document.getElementById('stage-card-border').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await saveViewportShot('mobile-p1_1-setup.png', { scenarioId: 'p1_1', phase: 'setup', viewport: '390x844', width: 390, height: 844 });

    await clickChoiceAndWait(cdp, 0, false);
    await cdp.js(`document.getElementById('stage-card-border').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await saveViewportShot('mobile-p1_1-optionA.png', { scenarioId: 'p1_1', phase: 'optionA', viewport: '390x844', width: 390, height: 844 });

    await launchDeckFromHub(cdp, 'part2');
    await jumpToScenarioStep(cdp, 'part2', 3);
    await waitForScenarioMounted(cdp, 'p2_4');
    await clickChoiceAndWait(cdp, 1, false);
    await cdp.js(`document.getElementById('stage-card-border').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await saveViewportShot('mobile-p2_4-optionB.png', { scenarioId: 'p2_4', phase: 'optionB', viewport: '390x844', width: 390, height: 844 });

    await cdp.js(`document.getElementById('dock-dossier').click()`);
    await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`);
    await saveViewportShot('mobile-dossier.png', { phase: 'dossier', viewport: '390x844', width: 390, height: 844 });

    await cdp.assertGlobalErrorGate('Screenshots');

    const manifest = {
        generatedAt: new Date().toISOString(),
        viewportDesktop: '1440x900',
        viewportMobile: '390x844',
        captures
    };
    fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    console.log(`PASS [Screenshots] Captured ${captures.length} PNGs + manifest.json in ${outDir}`);
}

// ============================================================================
// MAIN ENTRY POINT
// ============================================================================

async function main() {
    const startMs = Date.now();
    const opts = parseCliArgs(process.argv.slice(2));

    let serverHandle = null;
    let chromeHandle = null;
    let cdp = null;

    const cleanupAll = async () => {
        if (cdp) { try { cdp.close(); } catch (_) {} cdp = null; }
        if (chromeHandle) { await chromeHandle.cleanup(); chromeHandle = null; }
        if (serverHandle) { try { serverHandle.server.close(); } catch (_) {} serverHandle = null; }
    };

    const onSignal = async (sig) => {
        await cleanupAll();
        process.exit(sig === 'SIGINT' ? 130 : 143);
    };
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);

    try {
        const baseUrl = opts.url || (serverHandle = await startStaticServer(REPO_ROOT)).baseUrl;
        const cdpPort = opts.cdpPort || (chromeHandle = await launchEphemeralChrome()).port;
        cdp = await connectCdp(cdpPort, baseUrl, opts.timeoutMs);

        const summaries = [];
        for (const tier of opts.tiers) {
            if (tier === 1) summaries.push(await runTier1(cdp, opts));
            else if (tier === 2) summaries.push(await runTier2(cdp));
            else if (tier === 3) summaries.push(await runTier3(cdp));
            else if (tier === 4) summaries.push(await runTier4(cdp));
        }

        if (opts.screenshotsDir) {
            await runScreenshotCapture(cdp, opts.screenshotsDir);
        }

        const totalPassed = summaries.reduce((acc, s) => acc + s.passed, 0);
        const totalFailed = summaries.reduce((acc, s) => acc + s.failed, 0);
        const totalChecks = summaries.reduce((acc, s) => acc + s.total, 0);
        const durationMs = Date.now() - startMs;

        const finalReport = {
            status: totalFailed === 0 ? 'PASS' : 'FAIL',
            tiersRun: opts.tiers,
            passed: totalPassed,
            failed: totalFailed,
            total: totalChecks,
            durationMs,
            screenshotsDir: opts.screenshotsDir || null
        };
        console.log('FINAL SUMMARY:', JSON.stringify(finalReport));

        await cleanupAll();
        process.exit(totalFailed === 0 ? 0 : 1);
    } catch (err) {
        console.error('FATAL TEST RUNNER ERROR:', err?.stack || err);
        await cleanupAll();
        process.exit(1);
    }
}

if (require.main === module) main();

module.exports = { startStaticServer, launchEphemeralChrome, connectCdp };
