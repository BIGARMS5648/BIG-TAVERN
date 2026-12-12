import type { ArtBrief } from '../types';

/**
 * 톱니 공방 (machine): the hero, its ability, the cog token, then the 30 cards of `MACHINE` in set order.
 * Every subject shows what its card does as a visible scene, never as rules words or numbers.
 * The cog automaton is described the same way wherever it appears (hero ability, token, cog bomb, auto toolbox).
 */
export const MACHINE_BRIEFS: ArtBrief[] = [
  // Hero: the gearworks master who owns the workshop.
  {
    id: 'hero-machine', aspect: '1:1', shot: 'bust',
    subject: 'The master tinker who owns the gearworks: a broad-shouldered human woman in her late forties with grey-streaked black hair tied back under a scorched leather cap, a brass jeweller\'s loupe flipped up on the brim of her cap and a smear of soot along her strong jaw. A heavy brass-headed wrench rests on her shoulder, and she looks straight at the viewer with calm, proud authority.',
    background: 'her own cavernous workshop, half-built machines, hanging chains and a furnace glow fading into haze',
  },
  // Hero ability: summons a cog piece.
  {
    id: 'hero-machine-ability', aspect: '1:1', shot: 'object', focus: 'the freshly stamped cog automaton tumbling out of the press',
    subject: 'A massive blackened-iron stamping press has just slammed down and lifted again in a burst of steam. Out of its open jaws tumbles a freshly made cog automaton, its body a single thick toothed cog wheel standing on edge, with an amber eye-lamp flickering on in its hub, two short piston legs and two clamp hands, its edges still glowing orange from the die as it clatters onto the flagstones.',
    background: 'the press floor of the gearworks, drive belts, chains and racks of dies fading into furnace-lit gloom',
  },
  // Token: the cog piece.
  {
    id: 'tok-cog', aspect: '3:2', shot: 'full',
    subject: 'A squat clockwork automaton as heavy as a millstone, whose whole body is one thick toothed cog wheel of blackened iron standing on edge, chipped and oil-stained, with a single amber eye-lamp glowing in its hub. It stands planted on two short piston legs with clawed iron feet and raises two clamp hands, steam hissing from its joints, battered, sturdy and stubborn.',
    background: 'a workshop floor strewn with iron filings, a rack of hanging tools and a glowing furnace mouth behind',
  },

  // Build: frames that pay off when their parts are all bolted on.
  {
    id: 'mc-prototype-one', aspect: '3:2', shot: 'full',
    subject: 'A young gnome engineer with cropped copper hair and a grease-stained apron crouches on the broad shoulder of her first prototype, a boxy, unpainted iron machine on two thick legs, and tightens the last bolt on a freshly fitted brass part. As the machine is finished, its single eye-lamp blazes to life, and two fresh rolled blueprints, white line drawings only without any writing, are tucked under her arm.',
    background: 'a test bay in a cramped workshop, chains and oil lamps hanging from low smoke-blackened beams',
  },
  {
    id: 'mc-crank-generator', aspect: '3:2', shot: 'knee',
    subject: 'A broad dwarf woman mechanic with braided auburn hair and bare, scarred forearms leans her whole weight into the iron crank of a hulking power engine, a squat riveted machine built around a great spinning flywheel. Heavy leather drive belts and turning iron shafts run out from it to both sides, toward the dark shapes of other machines at the edges, whose fireboxes flare and vents puff fresh steam as the power reaches them.',
    background: 'a vaulted engine hall in a foundry, pipes and catwalks fading into soot-dark shadow',
  },
  {
    id: 'mc-unfinished-masterwork', aspect: '3:2', shot: 'full',
    subject: 'A colossal unfinished steel war machine stands caged in timber scaffolding, its armour plates only half riveted on and its open chest hatch showing a white-hot furnace core of frightening power. One giant arm ends in a bare mounting socket still waiting for its weapon. A lone gnome engineer on the scaffold, tiny beside it, welds a seam in a shower of sparks.',
    background: 'a cathedral-sized foundry hall at night, crane hooks and chains hanging in the furnace haze',
  },
  {
    id: 'mc-spyglass-lens', aspect: '3:2', shot: 'object', focus: 'the brass spyglass lens being clamped onto the machine',
    subject: 'A heavy brass spyglass lens on a jointed arm, freshly clamped onto the riveted iron head of a hulking machine, its telescoping tubes extending forward and its polished glass catching a bright glint as if peering far ahead. A wrench still hangs from a half-tightened bolt on the new mount, and fresh oil drips from the fitting.',
    background: 'a rooftop workshop platform at sunset, chimneys and distant hills behind',
  },
  {
    id: 'mc-copper-shield-plate', aspect: '3:2', shot: 'object', focus: 'the polished copper plate stopping the crossbow bolt',
    subject: 'A broad, polished copper armour plate newly bolted across the iron chest of a heavy machine, its fresh rivets still glowing orange. An incoming crossbow bolt strikes the plate and shatters against it in a bright burst of sparks, leaving the gleaming copper without a scratch.',
    background: 'a smoky foundry yard with stacked copper sheets and cooling racks',
  },
  {
    id: 'mc-spiral-drill', aspect: '3:2', shot: 'object', focus: 'the spinning spiral drill',
    subject: 'A heavy spiral drill of tempered steel being locked onto the forearm socket of a battle machine that already wears other bolted-on parts, a brass spyglass lens on its head and a polished copper plate on its chest. The drill is already spinning up with a howl, throwing hot metal shavings and sparks, its point aimed forward.',
    background: 'a narrow cobbled street outside a workshop, lamplit windows and steam drifting across',
  },
  {
    id: 'mc-ironclad-hull', aspect: '3:2', shot: 'object', focus: 'the massive iron hull being lowered into place',
    subject: 'A massive curved iron hull, thick as a castle gate and studded with heavy rivets, is lowered on crane chains over the frame of a squat machine, the first fist-sized bolts slamming home in bursts of sparks. Wide and immovable, the armoured machine looks like a fortress wall standing on legs.',
    background: 'a dockside assembly gantry at night, pulleys and chains overhead and dark water beyond',
  },
  {
    id: 'mc-wandering-inventor', aspect: '3:2', shot: 'waist',
    subject: 'A weathered travelling dwarf inventor in his fifties, stocky and broad-shouldered, with a braided grey beard, a soot-stained leather apron and brass goggles pushed up on his forehead. On his back he carries a towering brass-and-oak backpack workshop crammed with tools, coiled copper pipes and a small smoking chimney. He holds up a heavy spiral drill attachment in one thick gloved hand and inspects it with a proud, crooked grin.',
    background: 'a rainy crossroads at dusk, a warmly lit tavern far behind him',
  },

  // Wind-up: machines that come in asleep and wake with a strong effect.
  {
    id: 'mc-desk-alarm-clock', aspect: '3:2', shot: 'full',
    subject: 'A stout alarm-clock machine of blackened iron, as big as a barrel and as heavy as a church bell, squatting on four clawed iron legs, with twin bronze bells as big as helmets on its crown and a large winding key in its back. It has just woken: its striker hammer blurs between the bells, shaking off dust and sending rings of sound rippling through the air, while its plain dial, marked only with tick marks, glows amber.',
    background: 'the attic of a crossroads tavern under sloping rafters, grey dawn light through a round window',
  },
  {
    id: 'mc-sentry-automaton', aspect: '3:2', shot: 'full',
    subject: 'A tall iron sentry automaton stands asleep across a fortified gateway, its visor eyes dark, a huge tower shield and a halberd planted so firmly that nothing can pass. At its side, an elderly human mechanic with silver braids and a long leather coat reaches up and turns the great winding key in its back with both hands, the mainspring creaking tight.',
    background: 'a fortified town gate at dusk, torches on the wall and a wet cobbled road',
  },
  {
    id: 'mc-punchcard-calculator', aspect: '3:2', shot: 'knee',
    subject: 'A towering calculating engine on four riveted legs, a cabinet of brass drums, meshing gears and clacking levers, coming awake as its eye-lamps flicker on. An older goblin operator with half-moon spectacles and a long leather coat feeds a strip of holed paper into its intake, while two freshly punched paper slips, marked only with rows of holes, shoot out of its output slot.',
    background: 'a lamplit guild archive of tall shelves and rolled plans, dust floating in the light',
  },
  {
    id: 'mc-brass-windup-knight', aspect: '3:2', shot: 'full',
    subject: 'A towering brass clockwork knight snaps awake mid-stride, the slits of its visor flaring orange as the big winding key in its back spins loose. It drives forward in a heavy lunge with a long riveted lance, the point striking out at an unseen foe, steam bursting from its knee joints and its brass plates dented from old battles.',
    background: 'a moonlit castle courtyard with wet flagstones and a dark gatehouse',
  },
  {
    id: 'mc-pendulum-crusher', aspect: '3:2', shot: 'full',
    subject: 'A colossal iron gantry machine on four splayed legs wakes with a groan, and the huge spiked pendulum hanging beneath it makes its first sweeping swing low across the ground, scattering stone and splinters in a wide arc. A young dwarf operator with a shaved head and a soot-streaked face hauls the release lever in the open cab on top.',
    background: 'a quarry road at dawn, broken carts and scattered rubble',
  },
  {
    id: 'mc-wind-the-spring', aspect: '3:2', shot: 'object', focus: 'the turning winding key',
    subject: 'A large brass winding key turning in the back of a sleeping iron machine, the open hatch beside it showing the mainspring coiling tight and the gears starting to move. The machine\'s eye-lamp is flickering awake, and the burst of steam from the hatch lifts a single loose blueprint sheet, white line drawings only without any writing, into the air.',
    background: 'a quiet workshop at night, a single lantern and racks of tools in shadow',
  },
  {
    id: 'mc-eccentric-clockmaker', aspect: '3:2', shot: 'waist',
    subject: 'An elderly gnome clockmaker with wild white mutton-chop whiskers and a stack of brass magnifying lenses over one eye grips a long double-handled winding key with both hands, cranking it hard into the open back of a big clockwork machine in front of him. His velvet waistcoat is pinned with tiny tools, and his fierce, absorbed stare is fixed on the spinning gears.',
    background: 'a cluttered clockmaker\'s shop crowded with hanging pendulums and gear trains',
  },
  {
    id: 'mc-dawn-clock-tower', aspect: '3:2', shot: 'full',
    subject: 'A walking clock tower of stone and blackened iron strides on four great piston legs, the huge bronze bell in its open belfry ringing out shockwaves of golden light that roll outward. Its clock face, marked only with plain ticks, blazes with the sunrise. An old grey-bearded human engineer in the belfry hauls on the bell lever with both arms.',
    background: 'the rooftops of a steam city at first light, smokestacks and a pale gold sky',
  },

  // Overheat: machines that build up heat until they burst.
  {
    id: 'mc-little-boiler', aspect: '3:2', shot: 'full',
    subject: 'A squat, thick-walled iron boiler on two stubby legs, barely chest-high but heavy as an anvil, its seams glowing red and its rivets popping. Steam screams from a cracked valve and sparks pour from its short chimney. A young goblin driver perched on its back yanks a lever, gritting his teeth as the boiler is about to burst.',
    background: 'a narrow alley behind a foundry, puddles reflecting the red glow',
  },
  {
    id: 'mc-cog-bomb', aspect: '3:2', shot: 'full',
    subject: 'A round, riveted iron bomb-machine on three squat iron legs, its heavy shell cracking open along glowing red seams as it overheats. Through the widening cracks, two squat cog automatons, each with a toothed cog-wheel body and a single amber eye-lamp, are curled up inside, ready to spill out when it bursts. Steam jets from the stack on its top.',
    background: 'a cellar workshop with brick arches, coal heaps and a single hanging lamp',
  },
  {
    id: 'mc-chain-igniter', aspect: '3:2', shot: 'knee',
    subject: 'A tall, lean igniter machine of blackened iron with a ring of spinning flint wheels spitting sparks around its chest, glowing red-hot. From its shoulders, burning fuse chains whip outward to both sides, flames racing along every link like a chain reaction, as the machine starts to blow apart in a roaring burst of fire.',
    background: 'a rain-soaked rooftop at night, chimney pots and smoke lit orange by the blaze',
  },
  {
    id: 'mc-high-pressure-boiler', aspect: '3:2', shot: 'full',
    subject: 'A huge walking boiler on thick iron legs, its copper dome bulging and every pipe shuddering, white jets of steam screaming from split seams. Its pressure gauges, marked only with plain ticks, are all jammed against the red. A scarred human engineer clings to the ladder on its flank, straining with both hands to shut a jammed wheel valve as heat haze ripples around him.',
    background: 'a steelworks yard at night, rail tracks and glowing slag heaps',
  },
  {
    id: 'mc-runaway-locomotive', aspect: '3:2', shot: 'full',
    subject: 'A massive black steam locomotive tears off the end of its rails and barrels down a cobbled street, firebox blazing, sparks and coal smoke pouring from its tall stack, iron wheels throwing up broken stone. A grim human driver in her thirties, goggles down and scarf whipping, is braced in the open cab, hauling on a brake lever that no longer bites.',
    background: 'a crossroads market street at dusk, scattered crates and swinging lanterns',
  },
  {
    id: 'mc-shovel-of-coal', aspect: '3:2', shot: 'scene', focus: 'the shovel of glowing coal pouring into the firebox',
    subject: 'Seen past his shoulder, a grizzled dwarf stoker with soot-black bare arms heaves a heaped iron shovel of glowing coal into the open firebox door in the belly of a big iron machine. Flames roar up out of the door, the iron plates around it glow from dull red to bright orange, and the pipes above shudder and hiss with fresh steam.',
    background: 'the boiler room of a foundry, coal heaps and iron ductwork in deep shadow',
  },
  {
    id: 'mc-burst-safety-valve', aspect: '3:2', shot: 'object', focus: 'the bursting valve',
    subject: 'A close view of a riveted copper boiler at the exact instant its brass safety valve blows off. A violent jet of white scalding steam and orange sparks erupts diagonally across the image, the valve cap spins away through the air, and the needle of a pressure gauge, marked only with plain ticks, is jammed against the red end. Pipes shake loose.',
    background: 'a dark workshop lit from below by a furnace',
  },
  {
    id: 'mc-phoenix-furnace', aspect: '3:2', shot: 'full',
    subject: 'A towering furnace machine built like a great bird of riveted iron, its wings spread wide as fans of overlapping copper vanes and its chest a roaring furnace. It is bursting apart in a blaze of white-hot fire, yet at the heart of the flames new red-hot plates are already forming its body again, rising whole out of its own molten slag.',
    background: 'a ruined foundry open to the night sky, embers drifting upward',
  },

  // Core.
  {
    id: 'mc-steam-mender', aspect: '3:2', shot: 'waist',
    subject: 'A young goblin mechanic with sharp ears, a shaved scalp and a heavy canvas tool belt kneels beside the dented iron leg of a big machine, sealing a fresh copper patch over the dent with a hissing steam riveter. Glowing new rivets ring the patch, steam curls around her gloves, and her narrowed eyes are fixed on the work with quiet pride.',
    background: 'the stable yard of a roadside tavern, a cart and hanging lanterns behind',
  },
  {
    id: 'mc-auto-toolbox', aspect: '3:2', shot: 'full',
    subject: 'A walking tool chest as big as an ox cart, built of dented, oil-black iron plate with heavy brass corner straps, stands braced on four thick jointed iron legs like a piece of foundry machinery. Its lid is bolted shut, and two hinged work arms unfold from hatches in its flanks, gripping a heavy wrench and pincers. From a deep drawer in its side clambers a squat cog automaton with a toothed cog-wheel body and a single amber eye-lamp, freshly assembled and steaming.',
    background: 'the back storeroom of a tavern, barrels, crates and the warm glow of a doorway',
  },
  {
    id: 'mc-rivet-gun-shot', aspect: '3:2', shot: 'scene', focus: 'the red-hot rivet in flight',
    subject: 'Seen past her shoulder, a stout middle-aged gnome riveter in a scorched leather apron fires a heavy brass rivet gun from a swivel mount in a thunderous puff of steam. A single red-hot rivet streaks across the scene trailing sparks and punches straight through the riveted chest plate of a hostile iron war machine lumbering toward her, torn metal and molten droplets bursting out of its back as it staggers.',
    background: 'a smoky workshop courtyard at dusk, a broken gate behind the attacking machine',
  },
  {
    id: 'mc-blueprint-bundle', aspect: '3:2', shot: 'object', focus: 'the blueprint sheets fanning out of the bundle',
    subject: 'A thick bundle of rolled blueprints bursts its leather tie on a drafting table, the sheets springing open and fanning upward into the air. The deep blue sheets carry only white line drawings of gears, pistons and machine silhouettes, without any writing. A flickering oil lamp beside the bundle lights the rising sheets from below.',
    background: 'a drafting loft in a guildhall, tall arched windows and night outside',
  },
  {
    id: 'mc-clamp-trap', aspect: '3:2', shot: 'scene', focus: 'the iron jaws snapping shut on the battering ram',
    subject: 'A heavy spring-loaded iron clamp bursts up out of the cobblestones and bites shut around the front axle of a charging steam-driven battering ram, stopping it dead just short of a stout oak door. Its cog-toothed jaws lock tight, its chains snap taut to anchors in the ground, and dust and sparks explode around the ram, now held fast.',
    background: 'a narrow street before a fortified workshop door, lantern light on wet stone',
  },
  {
    id: 'mc-joint-dismantling', aspect: '3:2', shot: 'scene', focus: 'the enemy siege engine being torn apart',
    subject: 'Three heavy mechanical arms reach in from different sides, a crane claw, a spinning circular saw and a giant steam-driven wrench, and tear apart a hostile armoured siege engine in the middle of a foundry floor. Its plates peel away, rivets burst out like hail, and its frame buckles and collapses in a storm of sparks.',
    background: 'a foundry floor under a high roof, molten metal channels glowing in the dark',
  },
];
