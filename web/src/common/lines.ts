// What the announcer says besides the prompts (talk.ts decides when). Every line has a recording in
// web/src/voice: see "Look, music and announcer" in CLAUDE.md before changing any words.

export const LINES = {
  /** The lobby, while people join. */
  welcome: [
    "Well, well, well! Fresh eggs! Grab your phone, scan that code, and come on in. The water's boiling. Kidding!",
    "Welcome to Wisecrack! I'm your host. Yes, I'm a chicken. We're all going to be very normal about it.",
    "Come on in, pick a name, get comfy! If your name is fox, I'm going to need to see some ID.",
    "No rush, late birds! I can wait. I once sat on one egg for twenty-one days.",
    "Can't get in? Scan the code. Still can't get in? Find a child. They know things.",
    "Look at you all, up there in your little shells. I'm not crying. I've got something in my beady little eye.",
    "While we wait, people always ask me why I crossed the road. We are not discussing it.",
    "Ooh, another one hatched! Everybody act casual. Don't tell them they have to be funny.",
  ],
  /** The same, for a stage show's crowd. */
  stageWelcome: [
    "Ladies and gentlemen, welcome to Wisecrack live! Scan the code and grab your vote. Tonight, you're the judge!",
    "Look at the size of this crowd! I haven't seen this many faces since the county fair. I don't talk about the fair.",
    "No name, no sign up, just scan and tap! Nobody will ever know how you voted. I will.",
    "Get your phones out! Yes, out! For once, somebody is asking you to!",
  ],
  /** Round 1 starts. */
  start: [
    "Ladies, gentlemen, and Grandma... this is Wisecrack! Phones up! Your prompts are waiting!",
    "Here we go! I give you a prompt, you give me something funny. Or something true. Sometimes that's worse.",
    "Round one! Crack those knuckles, crack those jokes... and please don't crack anything else.",
    "Eggs, to your stations! Write the funniest thing you can think of. Then delete it, and write the one you were scared to.",
    "Here's how this works. You write, they vote, and somebody goes home with ruffled feathers. Let's play!",
    "And we're off! Check your phone! Nobody's going to grade you. They're going to vote on you. It's worse.",
    "Curtain up! Lights on! I've had a whole bowl of corn. Let's do this!",
    "Round one, everybody. Be kind, be clever, be quick. Two out of three is fine.",
  ],
  /** Round 2, where points really are doubled. */
  double: [
    "Round two! Everything's worth double! So that joke you've been saving? Spend it.",
    "Round two, where the points are twice as big... and I am exactly the same height.",
    "Back to your phones! Double points! I want twice the funny. I'll settle for one and a half.",
    "It's round two! Points are doubled! It's like finding a double yolk. The best kind of surprise.",
    "Round two! Double the points! Round one was just a warm-up. Tell yourself that.",
    "Double points! Sorry. I get loud when I'm happy. Double points.",
    "New prompts, double points, and nobody remembers what you wrote last round. I do.",
  ],
  /** Round 3, where points are tripled. */
  triple: [
    "Round three! Triple points! My little feathers can't take it!",
    "In a world... where points are tripled... you still have to type on your phone. Go!",
    "The points just tripled! If you're down at the bottom, here's a ladder. If you're up at the top... here's a banana peel.",
    "Round three! Worth three times as much! Aim high. Or low. Low gets votes.",
    "Everything's worth triple now. If you've been holding back to be polite... stop.",
    "It's round three, the points are triple, and I have been standing on these little legs all night.",
    "Triple points! One good joke could change everything. One bad joke... will just sound like Dad.",
  ],
  /** Partway through writing, while several people are still at it. */
  writing: [
    "Listen to that typing. Somebody out there just made themselves laugh. That's either very good or very bad.",
    "Nobody peek at your neighbor's phone. What did it say, though?",
    "Stuck? Write the first thing that pops into your head. Unless you're Grandpa.",
    "Spelling does not count! I type with a beak. I have no room to talk.",
    "Take your time! But not all of it. I can see the clock, and I don't love what it's doing.",
    "If you freeze up, there's a help button. Half the points, none of the shame. Well. Some of the shame.",
    "People ask how I come up with my material. I sit on it. For weeks.",
  ],
  /** The same, while a stage show's contestants write. */
  stageWriting: [
    "Our contestants are writing. They look calm. They are not calm.",
    "Give them a little cheer while they write! A little one. They're trying to think.",
    "While they work, turn to a stranger and say hello. There. Now you have a witness.",
  ],
  /** Everyone has finished writing but one. */
  hurry: [
    "One person is still writing. No rush. We're all just... staring.",
    "Everybody's done but one! Sweetheart, it's a joke, not a novel.",
    "We're waiting on one more egg! I have hatched things faster than this.",
    "One answer left. Did they fall asleep? Somebody poke them. Gently. They're an egg.",
    "Tick, tock! Tick, tock! That wasn't pressure. That was a clock impression.",
    "Last one! You can do it! At this point, it had better be hilarious.",
  ],
  /** Later in a long wait, from round 2 on (some look back at the last round). */
  banter: [
    "Fine. You want to know why I crossed the road? Who's asking?",
    "I wasn't the first choice for this job. They wanted a parrot. He kept repeating himself.",
    "There's a fella in the back with a very bushy tail. I'm not saying fox. I'm saying somebody lock the door.",
    "I love family game night. I came from a family of twelve. It was a carton.",
    "I told my mother I'm on television. She said, that's nice, dear. Then she asked about my cousin Nugget. We don't talk about Nugget.",
    "What smells so good in there? No. Don't tell me. Do not tell me.",
    "Quick tip from a professional. If nobody laughs, say it louder. That's my whole career.",
    "Somebody in this room votes for their own family every time. No names. But Grandma, I see you.",
    "You know who's funny? Whoever laughed before they hit send. That's not confidence. That's a cry for help.",
    "I've worked with some of the greats. Not tonight. But I have.",
    "My contract says I get paid in corn. I didn't have a lawyer. I had a goose.",
    "Is that an oven I hear? It's the air conditioner. We're fine. We're all fine.",
    "Posture, people! Funny comes from the diaphragm! I don't know if I have one.",
    "Quick head count! One, two, three... I should warn you, I can only count to a dozen.",
    "Between us, I laughed at the wrong answer earlier. I laughed at the loser. Moving on!",
    "The spelling tonight has really been something. I won't say what.",
    "I once told a joke so good, the whole barn went silent. They were asleep.",
    "Be nice to whoever's in last place. They're sitting very close to your drink.",
    "Somebody wrote an answer, read it, and sighed. Send it anyway! That's what I did with my headshot.",
    "Which came first, the chicken or the egg? Well, I'm the host. So, me.",
    "The couch has gone very quiet. Are we thinking, or are we fighting? I'll take either.",
    "I do all my own stunts. Today's stunt was stairs.",
    "If you're sitting next to somebody you love, give them a squeeze. Then tell them their answer was bad.",
    "No eggs were harmed in the making of this game. Emotionally? That's different.",
    "Who wants to hear me sing? Wow. That was fast.",
    "I asked for a dressing room. They gave me a box. It's a very nice box.",
    "Folks, my face hurts from smiling. And I have a beak. That shouldn't be possible.",
    "Okay, the road. It was a Tuesday. There was a truck. You know what? Let's just play.",
    "Look at everybody together in one room, laughing at a chicken. It's all I ever wanted.",
  ],
  /** The host is approving answers. */
  checking: [
    "The host is checking your answers. Nobody make any sudden movements.",
    "Quick inspection, folks! Every egg gets checked for cracks. We found some.",
    "Your host is reading all of it right now. Watch their face. Oh, that was an eyebrow.",
    "Just making sure this is fit for Grandma. Grandma wrote half of these.",
    "Your answers are under review. If yours disappears... we never spoke.",
  ],
  /** Between writing and voting. Keep these short: see ANSWERS_IN_MS. */
  answers: [
    "They're in! Everybody put down your drinks.",
    "Fresh batch! Still warm! Let's crack them open!",
    "I read them. I'd like to go back to the farm.",
    "Answers are in! I'm so proud. And so concerned.",
    "Ooh, somebody here is not okay. Let's look!",
    "Thumbs down, beaks up! Here we go!",
    "Somebody in this room wrote these. Look around.",
    "Time to see what you did! Nobody leaves.",
    "Well, well, well. You people came to play.",
    "Cover the children's ears! Oh. The children wrote them.",
  ],
  /** Sometimes, just before the next prompt is read. */
  next: [
    "Next! Keep it rolling!",
    "Plenty more where that came from! I checked.",
    "Next pair! Into the ring!",
    "Dust off those feathers! Another one's coming in!",
    "Oh, I've been waiting for this one.",
    "And now, for something even weirder.",
    "Back to the carton! Who's next?",
    "Careful with this one. It's hot!",
  ],
  /** Sometimes, right after the prompt is read. Short: people are voting. */
  vote: [
    "Two answers, one winner! Vote!",
    "Vote with your thumbs! Vote now!",
    "Which one got you? Be honest.",
    "Two eggs, one roost! Who's it going to be?",
    "I know who wrote these. I'm not telling.",
    "Vote for the funny one. Not the one your wife wrote.",
    "The jury will now vote. The jury is giggling.",
    "Phones up, thumbs out! Somebody's feelings depend on it.",
    "Ooh, tough one! Go with your gut!",
    "The writers can't vote on this one. So look who's sweating.",
  ],
  /** The same, for a stage show's crowd. */
  stageVote: [
    "Crowd, it's all you! Pick the funniest one and tap it!",
    "Voting's open! Which one did you laugh at?",
    "The contestants are watching you vote. Take your time.",
    "All those thumbs, one winner! Vote!",
    "Don't vote for your cousin. Vote for the joke.",
  ],
  /** A matchup is decided. All of these down to `helped` have to fit in REVEAL_MS. */
  reveal: [
    "And there's your winner! That one's going on the fridge.",
    "Points on the board! The other one was also... words.",
    "Ha! I'm stealing that. I'm telling everybody I wrote it.",
    "The people have spoken! The people are a little strange.",
    "Winner! And to the other egg, thank you for trying.",
    "Oh, that was good. I nearly dropped an egg.",
    "So that's who wrote it! It's always the quiet ones.",
    "Well earned! Don't look so smug. Okay, a little smug.",
    "That's how you do it! Somebody get that egg some corn!",
    "Democracy, everybody. It's messy, but it's funny.",
    "Take a bow! Not too far. You'll roll.",
    "Comedy! Real comedy! In my coop!",
  ],
  /** Won by a single vote. */
  close: [
    "Ooh, that was close! I need to sit down.",
    "By a feather! They got it by a feather!",
    "This room is divided! Dessert is going to be awkward.",
    "A photo finish! I blinked. I missed it.",
  ],
  /** The votes came out even. */
  split: [
    "Dead even! You people can't agree on anything.",
    "It's a tie! Everybody's a little bit funny. Nobody's very funny.",
    "Right down the middle! Share the points. Share.",
  ],
  /** One of the answers came from "Help me!". */
  helped: [
    "Psst. One of those was mine. I'm the help in Help Me.",
    "Somebody asked for help on that one. No judgment. Just half points.",
    "That answer came from the help button. You're welcome.",
    "I wrote one of those! I'm a writer! Somebody call my mother!",
  ],
  /** One answer got every vote. Fits in SWEEP_REVEAL_MS, like the next. */
  sweep: [
    "Clean sweep! That other egg is fried!",
    "Every vote? Every single one? Did you pay them?",
    "It's a wipeout! A moment of silence for the other answer. Okay, that's enough.",
    "One egg rose. One egg... got scrambled.",
    "Oh, that's not a win. That's a breakfast.",
    "Ooh. Ouch. Somebody go hug the other one.",
    "Total domination! I've never been so proud of something I didn't lay.",
  ],
  /** A stage answer took nearly the whole crowd. */
  stageLandslide: [
    "Landslide! This room has made up its mind!",
    "Did you see that? That's not a vote, that's a stampede!",
    "Nearly everybody! I'd like to meet the ones who held out.",
  ],
  /** The scoreboard after a round. */
  scores: [
    "Scoreboard time! If you're at the top, smile. If you're at the bottom, tell people you came for the snacks.",
    "I added these up myself. I have no fingers. Please be patient with me.",
    "Let's see the pecking order! That's a real thing. We invented it.",
    "Here are your standings! Somebody's climbing, somebody's falling, and somebody just said, it's only a game.",
    "Numbers! Everybody loves numbers! Oh. Not you. I'm sorry. You don't love these.",
    "The top egg can still fall. I've seen it happen. There was a whole nursery rhyme.",
    "Look at those scores! I'd be proud of any of them. Not that one.",
    "The leader is trying to look humble. It isn't going well.",
    "If you're behind, don't worry! The points only get bigger from here. If you're ahead... worry.",
    "Check the board! Oh, somebody is not happy. I love it when somebody's not happy.",
  ],
  /** The final round starts; its prompt is read right after. */
  last: [
    "This is it! The final round! It's worth the most, and everybody gets the same prompt. No place to hide.",
    "One last prompt. One last chance. One last handful of corn. It's the final round!",
    "It all comes down... to this. The final round. That's not drama. That's math.",
    "Final round, and it's the big one! Whoever's winning, hold on tight. Everybody else, go get them!",
    "Bring it in, eggs. Final round. I'm proud of you. Now get out there and be ridiculous!",
    "The final round decides everything. Well, the game. It decides the game.",
    "Final round! If you've got one great joke left in that shell, get it out!",
  ],
  /** The final's answers go up for a vote. */
  finalVote: [
    "Every answer, all at once! It's like a buffet. Pick your favorites!",
    "No voting for yourself! The phone won't let you. I tried.",
    "Last vote of the game! Take a good look. One of these is somebody's best work. I'm sorry.",
    "Read them all before you pick! Somebody worked very hard on the one at the bottom.",
    "Your final answers! What a lineup! What a mess! Vote!",
    "The crown is in your hands. Well, your thumbs. Choose!",
  ],
  /** The final's favorite answers. */
  finalResults: [
    "The votes are in. Nobody breathe. Okay, breathe. This takes a second.",
    "Here are your favorites! The cream of the crop. The top of the coop.",
    "Let's see who cracked the final. Oh, that is going to start an argument.",
    "Drumroll, please! I can't do it. I have wings. Just look at the screen!",
  ],
  winner: [
    "We have a winner! They grow up so fast. A little while ago, that was just an egg!",
    "Your Wisecrack champion! The funniest egg in the carton! Don't let it go to your yolk.",
    "It's over! Somebody won! Everybody else, you were delicious. Delightful! I said delightful!",
    "That's the game! Winner, stand up! Take a lap! A small lap. There's a coffee table.",
    "The votes are counted, there's yolk on everything, and we have a champion!",
    "Winner, you now rule the roost. The job has no pay, and everybody's mad at you.",
    "What a finish! Winner, that was brilliant. Everybody else, that was also a thing you did.",
    "Give it up for your winner! Clapping is free. I checked.",
  ],
  tie: [
    "It's a tie at the top! You can share the crown. You've shared a bathroom. You can share a crown.",
    "It's a double yolk! We've got a tie! That's good luck where I come from.",
    "All that voting, all that yelling, and it's a tie. Fine! I love it! Rematch!",
    "It's a tie! Back on the farm, we'd settle this with a staring contest. I never lost.",
  ],
  /** A little after the winner or tie line. */
  goodbye: [
    "That's the show, folks! Don't forget to tip your chicken. I take corn.",
    "You were wonderful. I say that to every carton. But this time, hardly any of you were cracked.",
    "Same eggs, new game? Somebody press the button. I can't. Wings.",
    "Before you go. You want to know why I crossed the road? Good night, everybody!",
    "I've got to be up at dawn. It's a family thing. Good night, you wonderful weirdos.",
    "From all of us here at the coop... it's just me... thanks for playing!",
  ],
} satisfies Record<string, string[]>;
export type Moment = keyof typeof LINES;

/** The clip for a line. The words are part of the name, so an edited line can't play its old recording. */
export function clipName(moment: Moment, line: string): string {
  let h = 5381;
  for (let i = 0; i < line.length; i++) h = ((h * 33) ^ line.charCodeAt(i)) >>> 0;
  return `${moment}-${h.toString(36)}`;
}

/** Picks one of `all` that hasn't been used until they all have, and never the same one twice running. */
export function pickLine(all: string[], used: string[], random: () => number = Math.random): string {
  const left = all.filter((l) => used.indexOf(l) < 0);
  const last = used.filter((l) => all.indexOf(l) >= 0).pop();
  const from = left.length ? left : all.filter((l) => l !== last);
  return from[Math.floor(random() * from.length)] ?? all[0];
}

/** `used` once `line` has been said; when that was the last of `all`, they start over. */
export function markUsed(all: string[], used: string[], line: string): string[] {
  const fresh = all.some((l) => used.indexOf(l) < 0);
  return [...(fresh ? used : used.filter((l) => all.indexOf(l) < 0)), line];
}
