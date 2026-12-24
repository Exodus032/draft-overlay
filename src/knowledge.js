'use strict';
// Why champions beat, lose to or suit each other. How much it matters is measured from
// real games in matchups.json, so a reason here only shows when the games agree with it.

const STATS = ['front', 'cc', 'peel', 'mobile', 'burst', 'early', 'gank', 'shred'];

// key: damage, melee or ranged, STATS from 0 to 3, then flags:
//   attach      rides an ally, so that ally is never alone     isolate     needs targets that stand alone
//   dash        useless when dashes are stopped                antidash    stops dashes
//   shot        relies on projectiles                          windwall    blocks projectiles
//   autos       relies on basic attacks                        antiauto    dodges, blinds or slows attacks
//   hook        relies on landing one catch                    spellshield ignores one catch
//   knockup     knocks enemies up                              airborne    needs a knock-up to ult
//   antimagic   strong into magic damage                       armor       strong into physical damage
//   hyper       carry that needs protection                    invade      jungler that wins early fights
const TABLE = `
aatrox        AD  M 220 11221 knockup
ahri          AP  R 020 32220 shot
akali         AP  M 010 33120 dash
akshan        AD  R 000 32221 autos
alistar       AP  M 333 11230 knockup
ambessa       AD  M 110 32221 dash
amumu         AP  M 331 12121
anivia        AP  R 031 02111 shot
annie         AP  R 030 03220
aphelios      AD  R 020 01102 hyper autos
ashe          AD  R 030 00221 shot autos
aurelionsol   AP  R 021 11112
aurora        AP  R 010 32210 shot
azir          AP  R 022 21112
bard          AP  R 032 11230 shot
belveth       AD  M 110 21113 dash autos knockup
blitzcrank    AP  M 231 02230 shot hook
brand         AP  R 020 02212 shot
braum         AP  M 333 10220 windwall knockup
briar         AD  M 110 12331 autos invade
caitlyn       AD  R 011 11301 shot autos
camille       AD  M 120 32231 dash
cassiopeia    AP  R 021 01212 antidash
chogath       AP  M 330 03112 knockup
corki         MIX R 000 22111 shot
darius        AD  M 210 02320
diana         AP  M 120 23120 dash
draven        AD  R 010 12311 hyper autos
drmundo       MIX M 300 01101
ekko          AP  M 020 33120 dash
elise         AP  R 020 23331 invade
evelynn       AP  M 010 23020
ezreal        AD  R 000 31100 shot
fiddlesticks  AP  R 030 03121
fiora         AD  M 010 31203 dash
fizz          AP  M 010 33120 dash
galio         AP  M 232 12130 knockup antimagic
gangplank     AD  R 010 03120
garen         AD  M 210 02201
gnar          AD  R 231 21202
gragas        AP  M 231 22230
graves        AD  R 100 23320 shot invade
gwen          AP  M 100 21113 dash
hecarim       AD  M 220 22230
heimerdinger  AP  R 021 01201 shot
hwei          AP  R 020 02110 shot
illaoi        AD  M 200 02211
irelia        AD  M 120 31212 dash
ivern         AP  R 023 00120
janna         AP  R 023 10220 antidash knockup
jarvaniv      AD  M 230 22330 knockup invade
jax           AD  M 120 21112 dash autos antiauto
jayce         AD  R 010 13310 shot
jhin          AD  R 020 02210 shot
jinx          AD  R 020 01112 hyper shot autos
kaisa         MIX R 000 22102 autos
kalista       AD  R 010 31312 dash shot autos
karma         AP  R 012 11320 shot
karthus       AP  R 010 02111
kassadin      AP  M 000 33020 dash antimagic
katarina      AP  M 000 33120 dash
kayle         MIX R 002 11012 hyper autos
kayn          AD  M 120 32121 dash
kennen        AP  R 030 12210
khazix        AD  M 000 33230 isolate invade
kindred       AD  R 012 21212 autos invade
kled          AD  M 220 22331
kogmaw        MIX R 010 00103 hyper shot autos
ksante        AD  M 331 21212 dash knockup
leblanc       AP  R 020 33220 shot
leesin        AD  M 120 33331 dash knockup invade
leona         AP  M 330 11330
lillia        AP  M 020 21112
lissandra     AP  R 030 22220
locke         AP  M 000 33120 dash
lucian        AD  R 000 32311 shot
lulu          AP  R 023 00211 knockup
lux           AP  R 021 03210 shot
malphite      AP  M 331 12110 antiauto knockup armor
malzahar      AP  R 030 01121 spellshield
maokai        AP  M 332 11220
masteryi      AD  M 000 21013 hyper autos
mel           AP  R 021 02210 shot windwall
milio         AP  R 013 00200
missfortune   AD  R 010 02210 shot
monkeyking    AD  M 230 23221 knockup
mordekaiser   AP  M 210 02211
morgana       AP  R 033 01210 shot spellshield
naafiri       AD  M 000 33230 dash invade
nami          AP  R 033 01210 knockup
nasus         AD  M 220 01011 antiauto
nautilus      AP  M 331 11330 hook knockup
neeko         AP  R 030 13220 shot
nidalee       AP  R 001 33330 shot invade
nilah         AD  M 010 22111 dash autos antiauto
nocturne      AD  M 110 22230 autos spellshield
nunu          AP  M 231 11230 knockup
olaf          AD  M 200 01321 invade
orianna       AP  R 022 02110 knockup
ornn          MIX M 331 11112 knockup
pantheon      AD  M 120 23330 antiauto invade
poppy         AD  M 332 11221 antidash knockup
pyke          AD  M 030 33230 hook
qiyana        AD  M 020 33230 dash
quinn         AD  R 011 22320 autos antiauto
rakan         AP  R 132 31220 knockup
rammus        AP  M 331 20120 antiauto armor
reksai        AD  M 120 22331 knockup invade
rell          AP  M 331 11220 knockup
renata        AP  R 032 00110
renekton      AD  M 220 22330 dash
rengar        AD  M 010 23220
riven         AD  M 120 32210 dash knockup
rumble        AP  M 110 12310
ryze          AP  R 020 11111
samira        AD  R 010 23210 hyper dash windwall autos
sejuani       AP  M 331 11131 knockup
senna         AD  R 022 00110 shot autos
seraphine     AP  R 032 01110 shot
sett          AD  M 220 02320
shaco         AD  M 010 33330 invade
shen          MIX M 322 11220 antiauto
shyvana       MIX M 200 12110
singed        AP  M 221 11110 antidash
sion          AD  M 331 02110 knockup
sivir         AD  R 000 10110 shot autos spellshield
skarner       MIX M 331 11231
smolder       AD  R 000 11012 hyper shot
sona          AP  R 022 00100
soraka        AP  R 023 00100
swain         AP  R 220 01210
sylas         AP  M 120 32120 dash
syndra        AP  R 021 03210 shot
tahmkench     AP  M 323 01221
taliyah       AP  R 021 12220 antidash shot
talon         AD  M 000 33230
taric         AP  M 233 00110
teemo         AP  R 010 01200 antiauto
thresh        AP  R 233 11230 shot hook
tristana      AD  R 011 22211 autos
trundle       AD  M 210 01213 autos
tryndamere    AD  M 000 21110 autos
twistedfate   AP  R 030 02120 shot
twitch        AD  R 000 01112 hyper autos
udyr          MIX M 210 11211
urgot         AD  R 220 10222
varus         MIX R 020 01212 shot
vayne         AD  R 010 21003 hyper autos
veigar        AP  R 031 03010
velkoz        AP  R 021 02111 shot
vex           AP  R 030 13220 antidash shot
vi            AD  M 230 23231 dash knockup
viego         AD  M 120 22111 autos
viktor        AP  R 020 02110
vladimir      AP  R 100 13010
volibear      MIX M 220 11331 invade
warwick       MIX M 220 10331 autos invade
xayah         AD  R 021 11110 shot autos
xerath        AP  R 020 02110 shot
xinzhao       AD  M 220 22330 knockup invade
yasuo         AD  M 010 32110 dash windwall airborne
yone          AD  M 020 32111 dash knockup
yorick        AD  M 111 01201
yunara        AD  R 000 10111 hyper autos
yuumi         AP  R 013 00010 attach
zaahen        AD  M 220 12211 knockup
zac           AP  M 331 21130 knockup
zed           AD  M 000 33220
zeri          AD  R 000 21111 hyper dash shot autos
ziggs         AP  R 010 02211 shot
zilean        AP  R 023 01110
zoe           AP  R 020 13200 shot
zyra          AP  R 030 02200
`;

const TRAITS = Object.fromEntries(TABLE.trim().split('\n').map((row) => {
  const [key, damage, reach, a, b, ...flags] = row.split(/\s+/);
  const traits = { key, damage, melee: reach === 'M' };
  STATS.forEach((stat, i) => { traits[stat] = Number((a + b)[i]); });
  for (const flag of flags) traits[flag] = true;
  return [key, traits];
}));

// Champion, why it beats the ones listed. {e} is the champion that gets beaten.
const BEATS = [
  ['khazix', 'catches {e} alone when he dives', 'xinzhao'],
  ['yuumi', 'leaves nobody isolated for {e}', 'khazix'],
  ['yuumi', 'cannot be hit by {e} while attached', 'xerath lux brand zyra morgana karthus seraphine velkoz'],
  ['vi', 'locks onto whoever {e} rides', 'yuumi'],
  ['sylas', 'steals the ult of {e}', 'shyvana malphite amumu hecarim ashe kennen lissandra rammus nasus alistar maokai sejuani kayle zilean leona'],
  ['taliyah', 'punishes every dash from {e}', 'kalista yasuo samira renekton akali belveth rakan nilah sylas riven naafiri monkeyking ahri leesin irelia ambessa yone zac'],
  ['poppy', 'stops the dashes of {e}', 'kalista kayn sylas yasuo zac samira rakan ambessa belveth irelia riven leesin naafiri tristana yone lucian akali gwen'],
  ['vex', 'fears {e} out of every dash', 'leblanc akali sylas yone riven leesin tristana ksante ambessa katarina kalista'],
  ['cassiopeia', 'grounds {e} and stops the dash', 'katarina riven akshan locke monkeyking rakan yasuo yone leona'],
  ['singed', 'grounds {e} and stops the jump', 'rell kled sylas gragas rakan alistar naafiri nocturne zaahen jax leona'],
  ['swain', 'drains {e} up close', 'nautilus alistar malphite blitzcrank leona rell sejuani thresh rammus amumu rakan braum nasus tahmkench sion'],
  ['sivir', 'spell shields the catch of {e}', 'blitzcrank leona nautilus malzahar thresh zac sion twistedfate'],
  ['nocturne', 'spell shields the ult of {e}', 'malzahar vi'],
  ['morgana', 'shields allies from the catch of {e}', 'maokai leona alistar sejuani amumu nautilus thresh'],
  ['malzahar', 'loses only a shield to the first hit of {e}', 'leblanc zoe'],
  ['malzahar', 'holds {e} still with his ult', 'yasuo samira masteryi warwick khazix akali'],
  ['milio', 'cleanses the crowd control of {e}', 'lillia morgana lissandra swain leona ashe amumu nocturne'],
  ['olaf', 'runs through the crowd control of {e}', 'amumu nocturne malzahar twistedfate maokai ashe fiddlesticks leona galio rammus vex morgana nasus'],
  ['drmundo', 'ignores the first crowd control of {e}', 'malphite zoe veigar vex lux morgana fiddlesticks renekton syndra xerath pantheon twistedfate'],
  ['gangplank', 'eats an orange against {e}', 'lillia twistedfate vex ashe morgana malzahar'],
  ['xayah', 'ults out of the engage of {e}', 'nautilus rakan galio zac alistar leona amumu sejuani maokai'],
  ['vladimir', 'pools away from {e}', 'vex malphite pyke neeko fizz veigar caitlyn'],
  ['fizz', 'hops over the key spell of {e}', 'mel syndra xerath amumu annie aurelionsol'],
  ['kayle', 'denies the ult of {e}', 'malzahar urgot zed vi'],
  ['taric', 'makes his team immune when {e} goes in', 'twitch samira masteryi volibear kled vi camille irelia'],
  ['zilean', 'undoes the kills of {e}', 'naafiri nocturne vi'],
  ['tahmkench', 'swallows whoever {e} goes for', 'masteryi'],
  ['xinzhao', 'cannot be hurt by {e} from afar in his ult', 'missfortune twitch zyra karthus lux heimerdinger akshan velkoz gangplank'],

  ['malphite', 'cripples the attack speed of {e}', 'tryndamere vayne quinn kayle akshan irelia draven kindred belveth aphelios trundle viego'],
  ['rammus', 'hurts {e} for every attack', 'jinx quinn viego masteryi akshan tristana kalista tryndamere belveth'],
  ['jax', 'dodges the attacks of {e}', 'irelia masteryi twitch yone kayle belveth trundle yasuo warwick briar volibear xinzhao'],
  ['nilah', 'dodges the attacks of {e}', 'twitch masteryi xinzhao briar volibear samira aphelios kaisa yasuo'],
  ['shen', 'blocks the attacks of {e}', 'twitch belveth masteryi irelia kindred jax'],
  ['teemo', 'blinds {e}', 'vayne tryndamere belveth zaahen briar volibear renekton'],
  ['nasus', 'withers {e}', 'tryndamere kayle twitch warwick vayne yasuo trundle'],
  ['braum', 'blocks the shots of {e} with his shield', 'twitch draven jhin kaisa ashe caitlyn ezreal lucian tristana'],
  ['yasuo', 'walls off the shots of {e}', 'akshan heimerdinger twitch draven twistedfate graves lux jhin missfortune ahri ezreal'],
  ['samira', 'cuts down the shots of {e}', 'twitch ashe nami twistedfate kindred akshan pyke seraphine draven aphelios caitlyn lux'],
  ['mel', 'reflects the shots of {e}', 'akshan ahri draven tristana seraphine caitlyn twistedfate kindred quinn'],

  ['gwen', 'cuts through the health of {e}', 'drmundo chogath sejuani sion mordekaiser tahmkench illaoi'],
  ['vayne', 'shreds {e} from range', 'mordekaiser drmundo sion volibear sett olaf ksante tahmkench kled shyvana'],
  ['kogmaw', 'shreds {e} from range', 'swain drmundo chogath sion skarner tahmkench'],
  ['lillia', 'burns {e} and stays out of reach', 'sejuani sion rammus poppy skarner shyvana drmundo malphite braum taric alistar chogath jax olaf rell'],
  ['fiora', 'wins the long duel with {e}', 'kled olaf mordekaiser aatrox ksante ornn yorick sion chogath drmundo'],
  ['mordekaiser', 'takes {e} away from the tentacles', 'illaoi'],
  ['mordekaiser', 'burns down tanks like {e}', 'malphite sejuani tahmkench chogath rammus skarner maokai sion zac amumu ornn'],
  ['trundle', 'steals the tank stats of {e}', 'drmundo rammus skarner sejuani'],

  ['galio', 'shrugs off the magic damage of {e}', 'katarina akali evelynn locke karthus diana elise sylas fizz leblanc kassadin'],
  ['kassadin', 'takes less magic damage from {e}', 'katarina velkoz xerath annie taliyah syndra lux leblanc fizz locke'],
  ['gnar', 'kites {e} from range', 'tryndamere sett volibear garen darius warwick renekton'],
  ['kayle', 'outranges {e} once she scales', 'garen illaoi sett volibear briar ksante singed'],
  ['quinn', 'kites {e} from range', 'volibear garen trundle warwick tryndamere darius'],
  ['jayce', 'kites {e} from range', 'udyr volibear darius nasus'],
  ['anivia', 'kites {e} from range', 'illaoi nasus sion drmundo volibear sett nunu'],
  ['kalista', 'hops away from {e}', 'drmundo tahmkench olaf sion tryndamere warwick'],
  ['heimerdinger', 'keeps {e} out with turrets', 'illaoi tahmkench mordekaiser warwick riven fiora'],

  ['lissandra', 'locks {e} down on the way in', 'akali yasuo riven fizz naafiri samira camille yone masteryi katarina'],
  ['twistedfate', 'stuns {e} with one card', 'akali vayne evelynn yone khazix pyke'],
  ['rakan', 'charms {e} out of nowhere', 'masteryi twitch kaisa samira xinzhao briar warwick akali'],
  ['rell', 'stops {e} with instant stuns', 'masteryi sylas yasuo kaisa'],
  ['leona', 'stops {e} with instant stuns', 'masteryi samira nunu yasuo warwick briar katarina'],
  ['alistar', 'knocks {e} away', 'masteryi samira yasuo naafiri nunu katarina fizz irelia warwick'],
  ['janna', 'blows {e} back', 'rell alistar kayn samira nilah zac naafiri shyvana'],
  ['lulu', 'polymorphs {e} on the way in', 'nilah naafiri masteryi vayne belveth kayn shaco samira yasuo yone zed'],
  ['gragas', 'knocks {e} out of the fight', 'tryndamere kayle masteryi warwick irelia'],
  ['leona', 'runs over the lane of {e} early', 'yuumi lulu'],
  ['nautilus', 'runs over the lane of {e} early', 'yuumi karma'],
  ['alistar', 'runs over the lane of {e} early', 'yuumi'],
  ['nautilus', 'needs one hook to kill {e}', 'jhin caitlyn vayne lucian ashe'],
  ['pyke', 'needs one hook to kill {e}', 'velkoz senna ashe anivia aurelionsol ziggs xerath hwei twitch lux varus missfortune'],
  ['blitzcrank', 'needs one hook to kill {e}', 'caitlyn milio lux ziggs senna xerath sona'],
  ['nocturne', 'dives {e} from across the map', 'xerath jinx senna missfortune veigar brand caitlyn velkoz lux twitch'],
];

// Champion, why it works with the ones listed.
const SUITS = [
  ['yuumi', 'rides a carry that goes in', 'lucian tristana katarina zeri'],
  ['yuumi', 'rides a tank into fights', 'malphite shen amumu rammus sejuani galio'],
  ['karthus', 'his ult finishes kills anywhere', 'akshan zed camille fiora talon quinn'],
  ['samira', 'crowd control starts her ult', 'nautilus amumu zac rell leona alistar'],
  ['yasuo', 'knock-ups start his ult', 'chogath zac gragas malphite ornn janna alistar rell diana'],
  ['taliyah', 'lockdown lands every boulder', 'nautilus alistar rell poppy'],
  ['braum', 'fast attacks trigger his stun', 'yunara twitch jinx vayne kogmaw'],
  ['jhin', 'any hit sets up his root', 'senna velkoz zyra brand karthus'],
  ['nautilus', 'one hook sets up everything else', 'swain zyra'],
  ['rakan', 'his charm lands her sleep', 'lillia'],
  ['xayah', 'made for each other', 'rakan'],
  ['kogmaw', 'the full protect-the-carry', 'lulu milio'],
  ['orianna', 'the dive delivers the ball', 'nocturne hecarim'],
  ['malzahar', 'holds targets for free kills', 'masteryi twitch'],
  ['ashe', 'chains one ult into the next', 'seraphine'],
];

// Champion, why it does not work with the ones listed.
const CLASHES = [
  ['yuumi', 'little to gain from a rider', 'jhin ezreal caitlyn ashe jinx aphelios missfortune varus smolder kogmaw'],
  ['samira', 'nothing starts her ult', 'lulu milio soraka yuumi'],
  ['lulu', 'attack speed is wasted here', 'jhin'],
];

// Judgement that outranks the numbers, in log-odds: champion, enemy, value, and whether an
// attached enemy cancels it. Averages hide these because they depend on the rest of the draft.
const PINS = [
  ['khazix', 'xinzhao', 0.22, 'alone'],
  ['khazix', 'yuumi', -0.3],
];

const pairKey = (a, b) => `${a} ${b}`;
const lookup = (groups) => {
  const map = new Map();
  for (const [key, why, others] of groups) for (const other of others.split(' ')) {
    if (!map.has(pairKey(key, other))) map.set(pairKey(key, other), why);
  }
  return map;
};
const beats = lookup(BEATS), suits = lookup(SUITS), clashes = lookup(CLASHES);
const pins = new Map(PINS.map(([a, b, delta, alone]) => [pairKey(a, b), { delta, alone: Boolean(alone) }]));
const either = (map, a, b) => map.get(pairKey(a, b)) ?? map.get(pairKey(b, a));

module.exports = {
  TRAITS, BEATS, SUITS, CLASHES, PINS,
  whyBeats: (a, b) => beats.get(pairKey(a, b)),
  whySuits: (a, b) => either(suits, a, b),
  whyClashes: (a, b) => either(clashes, a, b),
  pinned: (a, b) => pins.get(pairKey(a, b)),
};
