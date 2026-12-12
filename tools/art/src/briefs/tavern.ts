import type { ArtBrief } from '../types';

/**
 * 선술집 단골 (tavern): the hero, its ability, the welcome drink token, then the 30 cards of `TAVERN` in set order.
 * Every subject shows what its card does as a visible scene, never as rules words or numbers.
 * 건배 (toast) cards read as company and celebration, 팁 (tip) cards show coins changing hands, and
 * 취기 (tipsy) cards show bruised, roaring brawlers who look stronger for it; never gore, vomit or slapstick.
 * The pot boy is described the same way wherever he appears (his own card and the head cook's).
 */
export const TAVERN_BRIEFS: ArtBrief[] = [
  // Hero: the regular everyone knows, the tavern's unofficial boss.
  {
    id: 'hero-tavern', aspect: '1:1', shot: 'bust',
    subject: 'The regular everyone in the tavern knows, and quietly answers to: a heavyset half-orc man in his late fifties with a grey-streaked topknot, one chipped lower tusk and a weathered grey-green face creased by old scars and older laugh lines. A worn red wool scarf hangs over his broad shoulders, and he holds a dented pewter tankard against his chest, regarding the viewer with a slow, knowing half-smile of easy authority.',
    background: 'his usual corner booth in a crowded tavern hall, the other regulars blurred into candlelit haze',
  },
  // Hero ability: one friendly guest hits harder this turn. A scene, because the tankard is held in the hero's fist.
  {
    id: 'hero-tavern-ability', aspect: '1:1', shot: 'scene', focus: 'the dented pewter tankard raised high in the scarred fist',
    subject: 'Seen from just behind a broad shoulder wrapped in a red wool scarf, a scarred grey-green fist thrusts a dented pewter tankard high into the air in a roaring cheer, foam flying from the rim. Across the room, the comrade being cheered on, a young human woman brawler with cropped dark hair, roars back and surges forward with her fists up, a warm gold glow flaring along her arms.',
    background: 'a packed tavern hall at night, a cheering crowd half lost in smoky lamplight',
  },
  // Token: the welcome drink, worth a coin.
  {
    id: 'tok-welcome', aspect: '3:2', shot: 'object', focus: 'the steaming cup of spiced wine sliding down the bar',
    subject: 'A heavy pewter cup of steaming spiced red wine glides down a long, polished oak bar toward the viewer, leaving a short wet trail on the wood, a curl of orange peel and a cinnamon stick riding its rim. Beside it, a single bright copper coin spins on the counter, set out together with the drink as a welcome for a new arrival.',
    background: 'the long bar counter of a crossroads inn at opening time, a hearth glowing at the far end',
  },

  // Toast: company and celebration; the more regulars together, the stronger each card.
  {
    id: 'tv-pot-boy', aspect: '3:2', shot: 'knee',
    subject: 'A lanky teenage human pot boy with a shock of straw-coloured hair, a serious, sweat-streaked face and a stained leather apron shoulders his way through a packed room, brimming pewter tankards hooked on the fingers of both hands. Behind him, the regulars he has just served raise their fresh drinks with a roar and clench their free fists, fired up and spoiling for a fight.',
    background: 'a crowded taproom at the height of the evening, lamps hanging from smoke-dark beams',
  },
  {
    id: 'tv-twin-brewers', aspect: '3:2', shot: 'waist',
    subject: 'Identical twin dwarf brewers, two stocky women in their thirties with the same copper braids, the same burn-scarred forearms and the same frown of concentration, work a steaming copper mash tun side by side. One drives a long oak paddle through the mash while her twin empties a heavy sack of malted barley into the tun, the pair moving in perfect step.',
    background: 'a vaulted brewing cellar beneath the tavern, copper kettles and stacked plain unmarked casks in rising steam',
  },
  {
    id: 'tv-busy-barmaid', aspect: '3:2', shot: 'knee',
    subject: 'A brawny human barmaid in her late twenties, a sweat-damp dark braid pinned around her head and her sleeves shoved up over strong forearms, cuts through a packed, cheering crowd with a heavy oak tray of brimming tankards balanced high on one palm. With her free hand she scoops a fresh tankard off a passing table without breaking stride, her sharp eyes already on the next shout from the crowd.',
    background: 'a packed common room on a festival night, garlands of dried hops strung between the lamps',
  },
  {
    id: 'tv-wandering-bard', aspect: '3:2', shot: 'knee',
    subject: 'With one muddy boot up on a bench, a rangy half-orc woman bard in her forties, in a travel-stained green cloak with a heavy silver ring in one ear, strums a battered lute and sings full-throated. All around her, the listening regulars straighten up and square their shoulders, tankards lifted, a warm golden light catching their faces as they stand taller and broader with every verse.',
    background: 'a roadside inn\'s common room with a roaring hearth and wet cloaks steaming on pegs',
  },
  {
    id: 'tv-tavern-chorus', aspect: '3:2', shot: 'scene', focus: 'the golden wave of song bursting across the room',
    subject: 'Arm in arm along a long trestle table, a mixed row of dwarf, goblin, human and half-orc regulars throw back their heads and roar a drinking song together, tankards raised. The force of their voices bursts out across the room as a rolling wave of warm golden air that rattles the shutters and hurls a band of hooded troublemakers at the far door off their feet.',
    background: 'a timbered mead hall of a tavern under a high roof, lanterns hanging on chains',
  },
  {
    id: 'tv-veteran-mercenary', aspect: '3:2', shot: 'knee',
    subject: 'Setting down his tankard, a grizzled old dwarf mercenary in his sixties, his white beard bound with iron rings and his face seamed with old scars, rises from among his drinking companions. He hefts a battered round shield and an old war axe and plants himself squarely in front of their table, broader and steadier with friends at his back than he has been in years.',
    background: 'the back corner of a mercenaries\' tavern, weapons hung on wall pegs above a low fire',
  },
  {
    id: 'tv-head-cook', aspect: '3:2', shot: 'knee',
    subject: 'A huge, bald human head cook in his forties, red-faced from the heat, a stained white apron stretched over his barrel chest, bangs a heavy iron ladle against a copper pot and bellows orders across his kitchen. At his shout, two lanky teenage pot boys with straw-coloured hair and stained leather aprons come running in from either side, their arms full of plates and brimming tankards.',
    background: 'a roaring tavern kitchen with an open hearth, hanging hams and racks of copper pans',
  },
  {
    id: 'tv-table-pounding-giant', aspect: '3:2', shot: 'full',
    subject: 'A hulking hill giant, twice the height of the regulars around him and hunched under the smoke-blackened rafters, with a matted grey beard and a patched leather vest, hammers both fists down on a massive oak table. Each blow sends a shockwave rolling across the floorboards, tankards and plates leaping into the air, while the cheering regulars crowded around the table pound along with him, every one of them adding to the force.',
    background: 'a cavernous roadhouse built for giants, tree-trunk pillars and rafters lost in smoke',
  },

  // Tip: coins changing hands, spent the same turn.
  {
    id: 'tv-tip-jar', aspect: '3:2', shot: 'object', focus: 'the coin-heaped crock with coins arcing into it',
    subject: 'A squat glazed earthenware crock, plain and unmarked with no label, sits at the end of a polished bar, already heaped with plain copper and silver coins. More coins arc through the air into it from different directions across the counter, one ringing off the rim in a small burst of glints, while a row of emptied tankards stands along the bar beside it.',
    background: 'the serving end of a crowded bar, the blurred glow of a full room beyond',
  },
  {
    id: 'tv-arm-wrestling-bet', aspect: '3:2', shot: 'scene', focus: 'the locked hands straining above the heap of wagered coins',
    subject: 'Across a scarred oak table, a stocky young dwarf and a grey-haired half-orc woman lock hands in an arm-wrestling match, veins standing out, the wood cracking under their elbows. The dwarf\'s arm is being forced down, his face red with strain and his shoulder wrenched as his forearm is ground toward the splintering wood, yet he grins through the pain. Around them, onlookers slap more coins onto the growing heap of bets, and coins are already changing hands.',
    background: 'a smoky gambling den under the tavern, a single low lamp hanging over the table',
  },
  {
    id: 'tv-pack-peddler', aspect: '3:2', shot: 'knee',
    subject: 'A wiry old goblin peddler with long drooping ears, a weathered olive face and shrewd yellow eyes, bent under a towering pack of pots, lanterns, rope and bolts of cloth, holds out a squat, plain glazed earthenware crock in both hands, a few coins rattling inside. He offers it to the viewer with a sly, gap-toothed smile, as if it were the best bargain on the road.',
    background: 'a muddy crossroads in morning fog, covered carts lined up along the road',
  },
  {
    id: 'tv-high-roller', aspect: '3:2', shot: 'waist',
    subject: 'Leaning across a bare oak gaming table, a portly gnome high roller in his sixties, heavy-jowled and hard-eyed, his rumpled burgundy velvet coat trimmed with fur and every thick finger weighed down with gold rings, tosses a fat leather purse into the middle. It bursts open as it lands, a spill of plain gold coins rolling out toward the other players, and he does not even watch them go.',
    background: 'a private gaming room above a tavern, heavy drapes and a single brass lamp over the table',
  },
  {
    id: 'tv-ledger-noble', aspect: '3:2', shot: 'waist',
    subject: 'A gaunt human noblewoman in her sixties, fallen on hard times, sits very straight at a rickety table in a threadbare velvet gown with tarnished silver buttons and a frayed lace collar. A closed leather-bound ledger with a plain, unmarked cover rests under her gloved hand. As she does every morning, she sets one more silver coin onto the neat, growing stack at her elbow, with the cold dignity of someone who once owned the whole street.',
    background: 'a cramped attic room under the eaves of an inn, grey dawn light through a cracked window',
  },
  {
    id: 'tv-debt-collector', aspect: '3:2', shot: 'knee',
    subject: 'An iron-bound cudgel resting on one shoulder, a broad, scarred goblin debt collector in her forties, big for her kind and wrapped in a heavy leather coat, steps forward to collect and holds up a notched wooden tally stick of unpaid debts. Behind her, a crowd of grim regulars fills the alley, arms folded and knuckles cracking, every one of them lending weight to the blow she is about to deal.',
    background: 'a narrow back alley behind the tavern at night, wet cobbles and a single lantern over a door',
  },
  {
    id: 'tv-mercenary-captain', aspect: '3:2', shot: 'knee',
    subject: 'A battle-scarred human mercenary captain in her forties, in a dented steel breastplate over a red wool coat, a fat coin purse swinging at her belt, thrusts her broadsword forward and bellows the order to charge. Past her on both sides, her freshly paid mercenaries are already surging forward at a run, weapons drawn, not waiting a heartbeat longer.',
    background: 'the stable yard of a coaching inn at first light, saddled horses and an open gate onto the road',
  },
  {
    id: 'tv-disguised-dragon', aspect: '3:2', shot: 'knee',
    subject: 'A tall, gaunt traveller in a dusty grey hooded cloak rises from his stool at the bar as his disguise burns away: slit-pupilled golden eyes blaze under the hood, bronze scales spread across his cheeks and clawed hands, and a roaring sheet of fire pours from his jaws across the whole room. On the wall behind him, the firelight throws the vast shadow of a dragon with its wings spread, and the gold coin he paid for his drink still spins on the bar.',
    background: 'a crossroads inn taproom at night, stools overturned and the hearth flaring',
  },

  // Tipsy: brawlers who hit harder once they are hurt.
  {
    id: 'tv-angry-drunk', aspect: '3:2', shot: 'knee',
    subject: 'Knocked back against the bar a moment ago, a thick-necked dwarf in his forties comes back roaring, his cheeks flushed red with drink and a fresh purple bruise swelling under one eye. His shoulders are bunched, a broken chair leg is clenched in one fist, and the hit has only made him angrier, louder and far more dangerous than before.',
    background: 'the scarred end of a bar counter late at night, spilled ale glistening on the planks',
  },
  {
    id: 'tv-snake-wine-hunter', aspect: '3:2', shot: 'knee',
    subject: 'Throwing back a swig from a squat glass jar of snake wine with a coiled snake preserved inside, a lean goblin huntress in her thirties, in a fur-trimmed hood and patched leathers, bares her teeth, a fresh scrape across one forearm. Hurt, she has turned dangerous: her eyes have narrowed to yellow serpent slits, and a sickly green sheen of venom spreads along the curved blade of her hunting knife, beading at its point.',
    background: 'a hunters\' lodge tavern deep in the woods, antlers and pelts on the log walls',
  },
  {
    id: 'tv-bar-brawl', aspect: '3:2', shot: 'scene', focus: 'the oak table splitting in two at the heart of the brawl',
    subject: 'A full tavern brawl erupts across the room, hard and heavy: a dwarf swings a bench, a half-orc and a human trade punches, a goblin hurls a stool from the bar, and everybody lands and takes blows at once. At the heart of it, a heavy oak table splits in two under a pair of grappling brawlers, tankards, plates and splinters flying outward in every direction.',
    background: 'a lantern-lit tavern hall strewn with overturned benches, a smashed window letting in the night',
  },
  {
    id: 'tv-flying-chair', aspect: '3:2', shot: 'scene', focus: 'the heavy oak chair spinning down through the air',
    subject: 'Just as a hooded thug lunges forward with a raised club, a heavy oak chair comes spinning down from the gallery above, legs first, about to crash into the middle of the fight and knock everyone below off their feet, friend and foe alike. Splinters burst from where it has clipped a hanging lamp, and the brawlers below look up a moment too late.',
    background: 'a two-storey tavern hall ringed by a timber gallery, lamps swinging from the beams',
  },
  {
    id: 'tv-bloody-nosed-brawler', aspect: '3:2', shot: 'knee',
    subject: 'A rangy young human brawler in his twenties, bare-armed in an open leather vest, steps into the torchlit ring already fighting. His nose is swollen and knocked crooked by a fresh punch and his lower lip is fat and puffy; he rubs his nose with the back of a wrapped fist and grins, and instead of slowing him, the hit drives him straight forward into a charge, fists up and eyes blazing.',
    background: 'a tavern back yard at night, a ring of barrels and torches marking out a fighting space',
  },
  {
    id: 'tv-firewater-sailor', aspect: '3:2', shot: 'knee',
    subject: 'A gnarled old gnome sailor in his sixties, broad in the chest and weather-beaten, with a salt-white beard, a tarred wool sea coat and a gold ring in one ear, pours a clay jug of firewater into the raised cups of his crewmates, pale blue flames licking over every cup. The crew around him wince and gasp as it burns on the way down, faces flushing hot, then slam their cups down tougher than before.',
    background: 'a dockside tavern by the harbour, ship lanterns and rigging beyond the open door',
  },
  {
    id: 'tv-bandaged-pit-fighter', aspect: '3:2', shot: 'knee',
    subject: 'Wrapped from wrists to waist in grimy, sweat-stained bandages, a massive half-orc woman pit fighter in her thirties, one cheekbone puffed and purpled and her jaw bruised dark, drives a heavy wrapped fist forward at an unseen opponent with a savage roar. The more battered she gets, the harder she hits: a warm glow seeps out from under her bandages with the blow, as if each punch she lands knits her back together.',
    background: 'a sunken sand fighting pit beneath a tavern, shouting spectators behind a timber rail',
  },
  {
    id: 'tv-one-eyed-brawl-king', aspect: '3:2', shot: 'full',
    subject: 'The undisputed king of the tavern brawl, a huge, barrel-chested half-orc in his fifties with an iron patch over one eye, a broken tusk and a heavy, battered pewter crown, stands on top of a table with his arms flung wide and roars as the whole hall erupts into a closing-time brawl around him. He is bruised all over, his big fists swollen from a long night of fighting, and he looks all the more dangerous for it.',
    background: 'a tavern hall at closing time, the last lamps swinging over upturned tables',
  },

  // Core.
  {
    id: 'tv-mug-toss', aspect: '3:2', shot: 'scene', focus: 'the spinning pewter tankard in flight',
    subject: 'Seen past her shoulder from behind the bar, a stout gnome barkeep in a leather apron hurls a heavy pewter tankard overarm across the room. The tankard spins end over end through the smoky air, trailing a streak of ale and foam, a split second from smashing into the raised arm of a hooded troublemaker by the door.',
    background: 'a long stone-floored tavern room with the front door thrown open onto the night',
  },
  {
    id: 'tv-old-storyteller', aspect: '3:2', shot: 'waist',
    subject: 'An ancient gnome storyteller, a bent, rawboned woman with a deeply lined face, a long white braid and sharp, heavy-lidded eyes, sits by the hearth wrapped in a patched shawl, one gnarled finger raised as she spins a tale. In the smoke rising from the fire, faint shapes of her story take form, a ship in a storm, a walled city, a winged beast, while regulars lean in from the shadows to listen.',
    background: 'the hearth corner of an old inn late at night, a kettle hanging over the embers',
  },
  {
    id: 'tv-stubborn-regular', aspect: '3:2', shot: 'full',
    subject: 'Thrown out into the street yet again, a stubborn old dwarf woman in her seventies, wiry and bow-legged, with a battered felt hat jammed down over her grey braids and mud on her coat, has already picked herself up and is stalking straight back toward the tavern door, jaw set, an empty tankard still gripped in one fist.',
    background: 'the muddy street outside a tavern\'s front door at night, warm light spilling from the doorway',
  },
  {
    id: 'tv-cellar-trapdoor', aspect: '3:2', shot: 'scene', focus: 'the heavy oak trapdoor swinging open beneath the newcomer\'s boots',
    subject: 'The moment a swaggering newcomer in a long travelling cloak steps into the inn, the heavy, iron-banded oak trapdoor under his boots swings down on its hinges with a crash. He is caught at the very instant the floor vanishes, still upright and rigid with grim shock, his cloak lifting around him, and beneath him the open hatch drops away into deep, cold darkness, a thin shaft of lamplight slanting down into the black.',
    background: 'the flagstoned entrance passage of an old inn, the front door ajar on the night',
  },
  {
    id: 'tv-tavern-bouncer', aspect: '3:2', shot: 'knee',
    subject: 'A towering human woman bouncer in her forties, shoulders as wide as the doorway she fills, arms folded across a studded leather jerkin, stands planted in the tavern door so that nobody gets past her. Yesterday\'s bruises on her face are already fading to yellow, and she holds a cold, dripping tankard against a fresh bruise on her jaw with calm, unbothered patience.',
    background: 'the front step of a tavern under a hanging lantern, rain slanting across the dark street',
  },
  {
    id: 'tv-tankard-juggler', aspect: '3:2', shot: 'knee',
    subject: 'A lean goblin juggler in his thirties, in a patched crimson doublet, with a scarred cheek and hard, narrowed eyes, has a ring of heavy pewter tankards wheeling in a high arc above his head without spilling a drop. Now he snatches two of them out of the air, one gripped firmly in each fist, and cocks both arms back to hurl them at a target across the tent while the rest still turn overhead.',
    background: 'a fairground beer tent at dusk, lanterns strung along the canvas over crowded trestle tables',
  },
];
