// Gus and his material. Each joke is [setup, punchline].
export const JOKES = [
  ['Why did the skier bring a ladder?', 'He heard the powder was next level.'],
  ['What do you call a snowboarder without a girlfriend?', 'Homeless. His mom says hi, by the way.'],
  ['Why do bow hunters make great skiers?', 'They always find the right arrow on the trail map.'],
  ['I used to be a ski instructor.', 'Then it all went downhill.'],
  ['How does Wolf Creek say goodbye?', 'It does not. It just drifts off.'],
  ['What do you get when you cross a snowman and a vampire?', 'Frostbite. I also have gloves on aisle two.'],
  ['Why was the archer so calm in the lift line?', 'He was used to waiting with a quiver.'],
  ['What is a ski tech\'s favorite music?', 'Wax. On vinyl.'],
  ['My wife told me to stop skiing or she would leave.', 'I am going to miss her on Tuesdays.'],
  ['Why did the snowboard break up with the bindings?', 'It felt too attached.'],
  ['How many snowboarders does it take to change a light bulb?', 'Fifty. One to change it, and forty-nine to say "I could do that switch."'],
  ['What do you call an old snowman?', 'Water.'],
  ['Why did the bow go to therapy?', 'Too much tension, and nobody to string it along.'],
  ['Did you hear about the skier who fell in love with a mogul?', 'It was a bumpy relationship.'],
  ['What did the powder say to the skier?', 'Nothing. It was in-deep thought.'],
  ['I tried to catch some fog on Wolf Creek Pass.', 'I mist.'],
  ['Why are chairlifts terrible at keeping secrets?', 'They are always letting people off.'],
  ['What do you call a bear on skis?', 'A polar carver.'],
  ['I told my skis a joke.', 'They were on the edge of their feet.'],
  ['Why did the arrow get promoted?', 'It always got straight to the point.'],
  ['What is the hardest part about learning to snowboard?', 'The snow.'],
  ['Why does Bigfoot never rent boots from me?', 'We only go up to size Yeti-nine.'],
  ['How do you organize a party on the mountain?', 'You planet. Wait, that is space. You plan-it at the summit.'],
  ['Why did the scarecrow win the powder race?', 'He was out standing in his snowfield.'],
  ['Did you hear about the archery store that closed?', 'Too many people kept missing it.'],
  ['What do you call a slow skier?', 'A slope-poke.'],
  ['Why do Colorado ghosts love Alberta Peak?', 'Best boo-tie rental in the state.'],
  ['My doctor says I have a serious powder problem.', 'I said, "Doc, I can quit any time it melts."'],
  ['What do you sing at a snowman\'s birthday?', '"Freeze a jolly good fellow."'],
  ['Why did the ski pole get all the attention?', 'It made a lot of good points.'],
  ['I bought my bow at half price.', 'There were strings attached.'],
  ['What did the hat say to the goggles?', 'You hang around here. I will go on a head.'],
  ['Why was the snowboarder bad at chess?', 'He kept trying to slide the board.'],
  ['What is a snowplow driver\'s favorite game at Wolf Creek?', 'Truth or bare road.'],
  ['Why did the skier cross the road?', 'He did not see the "Trail Ends" sign.'],
  ['How do mountains stay warm in winter?', 'Snowcaps.'],
  ['What do you call an archer who also tunes skis?', 'A real edge-case with a point.'],
  ['We got four feet of snow last night.', 'I only needed two. The other two are the dog\'s.'],
  ['Why did the avalanche get fired?', 'It let everything slide.'],
  ['What do ski patrollers eat for breakfast?', 'Emergency toast. It is always in a jam.'],
];
export const QUIPS = {
  ski: ['Two planks, zero regrets.', 'Those skis match your eyes. If you have blue wax eyes.', 'Good pick. The last owner only screamed a little.', 'Skis! Because one board was not enough to forget where you left it.'],
  board: ['Sideways it is. Your knees will send me a card.', 'That board has never fallen. It has just never been ridden.', 'Great choice. Sitting down in the snow comes free.', 'Ooh, shiny. The trees will see you coming.'],
  outfit: ['Looking sharp! And I sell arrows, so I know sharp.', 'That jacket adds ten percent style and no percent talent.', 'Bold. My eyes will adjust by spring.', 'If you get lost, search and rescue will at least compliment you.'],
  head: ['Now that is using your head.', 'Hat hair is a lifestyle. Welcome.', 'I would wear it, but nobody makes one for a head this full of jokes.', 'Fits like a glove. Which is odd, for a hat.'],
  buy: ['Sold! No refunds. Okay, sixty-five percent refunds.', 'Cha-ching! That is the sound of my lift pass.', 'Pleasure doing business. Mostly for me.', 'Excellent taste. Terrible haggling.', 'Wear it in good health. Or at least in good snow.'],
  sell: ['I will trade you. That is just how I roll. Downhill.', 'A trade-in! I would call it used, but you hardly did.', 'Selling gear is a slippery slope. Luckily, that is my address.', 'I will find it a good home. Probably mine.', 'You are parting ways? Bindings can be so hard to break.'],
  craft: ['Fresh off the press! Careful, the wax is still judging you.', 'One of a kind. Like my jokes, if you do not count the repeats.', 'I built that with my own two hands. And eleven of my thumbs.', 'A custom job! Now everybody will know who fell.'],
};

const KEY = 'endless-winter.jokes';
/** Deals every joke once, in random order, before any comes round again. The deck survives a reload. */
export class Deck {
  constructor(n = JOKES.length) {
    this.n = n; this.left = [];
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.n === n && Array.isArray(s.left)) { this.left = [...new Set(s.left.filter((i) => Number.isInteger(i) && i >= 0 && i < n))]; this.last = s.last; } } catch { /* private mode, or not ours */ }
  }
  next() {
    if (!this.left.length) {
      const a = Array.from({ length: this.n }, (_, i) => i);
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      if (a.at(-1) === this.last) [a[0], a[a.length - 1]] = [a[a.length - 1], a[0]]; // never the same one twice running
      this.left = a;
    }
    this.last = this.left.pop();
    try { localStorage.setItem(KEY, JSON.stringify({ n: this.n, left: this.left, last: this.last })); } catch { /* private mode */ }
    return this.last;
  }
}
