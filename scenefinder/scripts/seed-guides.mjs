/**
 * Pillar guides (one per topic cluster). Same shape as the first guide in seed-data.mjs.
 * Text is original and limited to plot, cast, year and US rating; tables that carry a
 * "US rating" column are checked against the movie entries by validate().
 * Drafted from memory of the films, not checked against a licensed source.
 */
const g = (slug, cluster, keyword, title, description, intro, sections, faq, collections) => ({ slug, cluster, keyword, title, description, intro, sections, faq, collections });
const sec = (id, h2, paras, movies = [], table) => ({ id, h2, paras, movies, ...(table ? { table } : {}) });

export default [
  g('buddy-comedy-movies', 'buddy', 'buddy comedy movies',
    `Buddy Comedy Movies: A Guide to Best Friends, Bad Ideas and Mismatched Partners`,
    `A guide to buddy comedies: the main types, the films that define each one, and how to pick between them by tone and rating.`,
    `A buddy comedy is a film where the relationship between two people is the plot. There may be a case to solve, a road to drive or a party to reach, but what you remember is how the pair talk to each other. This guide sorts the best-known examples by the kind of pairing involved - equals, opposites or old friends - so you can find the one a clip came from or pick one for tonight.`,
    [
      sec('what-it-is', 'What counts as a buddy comedy', [
        `The test is simple: take one of the two leads out and see whether there is still a film. In a buddy comedy there is not. The jokes come from two people reacting to each other, and the story is usually a friendship being formed, tested or repaired.`,
        `That is why these films produce so many shareable scenes. A two-person argument needs no set-up, and a clip of two characters bickering in a car works even if you have never seen the rest. It is also why the genre keeps going: put two performers with different rhythms next to each other and you get something neither would produce alone.`,
        `The films split into three broad groups. Some pair two people who are the same kind of fool. Some pair opposites and make them work together. And some are about friends who have known each other too long. The sections below take each in turn.`,
      ]),
      sec('two-of-a-kind', 'Two of a kind', [
        `The purest version puts two people on the same wavelength and lets them make each other worse. Dumb and Dumber is the template: Lloyd and Harry are equally clueless and equally sincere, and their friendship survives everything they do to it on the road to Aspen.`,
        `Step Brothers moves the idea indoors. Brennan and Dale are forty-year-olds who live with their parents and start out as enemies, then find they agree on everything that matters to them. Talladega Nights has the same two actors as a racing driver and the best friend who has always let him win. In all three, neither character is the sensible one - the comedy comes from there being nobody to say stop.`,
      ], ['Dumb and Dumber', 'Step Brothers', 'Talladega Nights: The Ballad of Ricky Bobby']),
      sec('mismatched-partners', 'Mismatched partners', [
        `The second group forces two opposites to work together, most often as police. Rush Hour pairs a Hong Kong detective who says little with a Los Angeles one who never stops talking. Bad Boys puts a wealthy bachelor and a worn-out family man in the same car. The Other Guys gives a furious street cop a partner who loves paperwork.`,
        `21 Jump Street and Central Intelligence add a twist from school: in both, the pecking order the characters grew up with has been turned upside down by the time the story starts. If the clip you saw involved two officers arguing in the middle of a chase, it is probably from this group, and our buddy-cop list goes into more detail.`,
      ], ['Rush Hour', 'Bad Boys', 'The Other Guys', '21 Jump Street', 'Central Intelligence']),
      sec('old-friends', 'Old friends and one long night', [
        `The third group is about friendships that already exist. Superbad follows two school friends through a single night just before they are separated. Friday spends one day on a porch with two friends and a problem that has to be fixed by evening. The Hangover turns a group of friends into detectives looking into their own behaviour.`,
        `Wedding Crashers and Grown Ups look at what happens later. In one, two friends have built their lives around a shared routine and one of them wants to stop. In the other, five men who have not seen each other for years go straight back to behaving like twelve-year-olds. These are the films where the comedy is most likely to turn sincere near the end.`,
      ], ['Superbad', 'Friday', 'The Hangover', 'Wedding Crashers', 'Grown Ups']),
      sec('which-one', 'Which one should you watch?', [
        `Rating is the quickest filter, because the genre runs from family-friendly to very crude. The table uses each film's US rating; the movie pages have fuller content notes.`,
      ], [], { head: ['Movie', 'US rating', 'The pair', 'Best for'], rows: [
        ['Dumb and Dumber', 'PG-13', 'Two sweet-natured fools', 'Silly, quotable road-trip comedy'],
        ['Rush Hour', 'PG-13', 'Quiet fighter, loud talker', 'Action and jokes in equal parts'],
        ['Central Intelligence', 'PG-13', 'Giant oddball, nervous accountant', 'A light, friendly watch'],
        ['The Other Guys', 'PG-13', 'Angry cop, happy desk worker', 'Fans of absurd arguments'],
        ['Talladega Nights: The Ballad of Ricky Bobby', 'PG-13', 'Champion and his loyal number two', 'Sports comedy with improvised riffs'],
        ['Step Brothers', 'R', 'Two overgrown children', 'Crude and endlessly quoted'],
        ['Superbad', 'R', 'School friends about to part', 'Filthy, with real feeling underneath'],
        ['21 Jump Street', 'R', 'Former bully and former victim', 'Self-aware action comedy'],
        ['The Hangover', 'R', 'A group retracing a lost night', 'A mystery plot with adult humor'],
        ['Friday', 'R', 'Two friends on a porch', 'A relaxed, low-stakes hang-out film'],
      ] }),
    ],
    [
      [`What is a buddy comedy?`, `A comedy built around the relationship between two main characters, where the jokes come from how the pair interact. Buddy-cop films, road-trip comedies and one-night friendship stories are all versions of it.`],
      [`What is the movie with two grown men who share a bunk bed?`, `Step Brothers (2008), with Will Ferrell and John C. Reilly as two forty-year-olds made to share a room when their parents marry.`],
      [`What is the movie where two friends drive to Aspen?`, `Dumb and Dumber (1994), with Jim Carrey and Jeff Daniels, who cross the country to return a briefcase.`],
      [`Which buddy comedies are not rated R?`, `Of the films in this guide, Dumb and Dumber, Rush Hour, Central Intelligence, The Other Guys and Talladega Nights are rated PG-13. Step Brothers, Superbad, 21 Jump Street, The Hangover and Friday are rated R.`],
      [`Where can I watch these movies?`, `Catalogues change and differ by country. Each movie page shows a streaming service only when we have checked it and gives the date; otherwise it offers direct search links.`],
    ],
    ['buddy-cop-comedies', 'movies-like-step-brothers', 'movies-like-superbad']),

  g('family-comedy-movies', 'family', 'family comedy movies',
    `Family Comedy Movies: What to Watch Together, Sorted by Age and Rating`,
    `A guide to live-action family comedies, grouped by US rating, with notes on what each one contains and who it suits.`,
    `Choosing a comedy for a mixed-age room is harder than choosing one for adults: it has to be funny to a ten-year-old without boring a parent or embarrassing a teenager. This guide covers live-action comedies only, groups them by US rating, and says plainly what is in each one, so you can decide what suits your household.`,
    [
      sec('how-to-choose', 'How to choose', [
        `The US rating is a starting point, not an answer. A PG film from 1990 can contain slapstick violence that would be handled differently today, and a PG-13 comedy can be gentler than its rating suggests or a good deal ruder. What matters is the kind of content, and families differ on which kind they mind.`,
        `So this guide separates three things: physical comedy, where people get hurt in a cartoon way; innuendo, which is aimed over children's heads; and language. Each film below is described in those terms. Where a film's humor has dated, we say so.`,
        `Every title here is live action. If you are looking for non-animated comedies specifically - a common search - everything on this page qualifies.`,
        `One practical tip: with a mixed-age group, choose for the youngest person in the room and let the film's craft carry the adults. The best family comedies were written on two levels, and a parent watching Home Alone or Mrs. Doubtfire for the tenth time will usually still find something new in the performances.`,
      ]),
      sec('pg', 'Rated PG: the widest audience', [
        `Home Alone is the obvious start. A boy left behind at Christmas defends his house against two burglars, and the last half hour is slapstick taken straight from cartoons. Nobody is seriously hurt on screen, but the falls and burns are constant, which is worth knowing for very young viewers.`,
        `Elf has almost nothing to worry about: a man raised at the North Pole goes to New York to find his father, and his innocence is the whole joke. Napoleon Dynamite is the odd one out - a slow, deadpan film about a small-town teenager with no bad language at all. Younger children may be puzzled by it; older ones often love it.`,
      ], ['Home Alone', 'Elf', 'Napoleon Dynamite']),
      sec('pg13-gentle', 'Rated PG-13, but gentle', [
        `Mrs. Doubtfire is about a father who disguises himself as a nanny to see his children after a divorce. The comedy is warm, with some innuendo and a little language, and the divorce itself is treated honestly, which can be useful or difficult depending on the child.`,
        `School of Rock has a fake substitute teacher turning a class into a band. There is mild language and a hero who lies to everyone, but the film is on the children's side throughout. Liar Liar gives a dishonest lawyer one day when he cannot lie; it has more innuendo than the other two, mostly delivered too fast for young children to follow.`,
      ], ['Mrs. Doubtfire', 'School of Rock', 'Liar Liar']),
      sec('teens', 'For families with teenagers', [
        `Once everyone in the room is thirteen or over, the choice widens. Mean Girls is a sharp comedy about how a school's social order works, with frank talk about sex and reputation. Legally Blonde and Miss Congeniality are both about women who are underestimated, and both are light on anything a parent would mind.`,
        `Big Daddy and Grown Ups are comedies about parenthood from the adult's side. Both lean on crude humor - bodily functions, mostly - and will suit some households more than others. Our family movie night list picks out the safest options.`,
      ], ['Mean Girls', 'Legally Blonde', 'Miss Congeniality', 'Big Daddy', 'Grown Ups']),
      sec('at-a-glance', 'At a glance', [
        `The notes below summarise what each film contains. They are a guide to tone, not a substitute for a detailed parents' guide.`,
      ], [], { head: ['Movie', 'US rating', 'Main thing to know'], rows: [
        ['Elf', 'PG', 'Very mild; some rude noises'],
        ['Home Alone', 'PG', 'Constant cartoon-style violence in the last act'],
        ['Napoleon Dynamite', 'PG', 'Clean; slow pace may lose young children'],
        ['School of Rock', 'PG-13', 'Mild language; hero lies throughout'],
        ['Mrs. Doubtfire', 'PG-13', 'Divorce theme, some innuendo'],
        ['Liar Liar', 'PG-13', 'Frequent innuendo, some language'],
        ['Legally Blonde', 'PG-13', 'Mild language and sexual references'],
        ['Miss Congeniality', 'PG-13', 'Mild action violence and innuendo'],
        ['Mean Girls', 'PG-13', 'Frank talk about sex; teenage drinking'],
        ['Big Daddy', 'PG-13', 'Crude humor; poor parenting played for laughs'],
        ['Grown Ups', 'PG-13', 'Crude humor throughout'],
      ] }),
    ],
    [
      [`What is a good family comedy that is not animated?`, `Home Alone, Elf, Mrs. Doubtfire and School of Rock are all live action and suit a wide age range. Every film in this guide is non-animated.`],
      [`Which family comedies are rated PG?`, `Of the films in this guide, Home Alone, Elf and Napoleon Dynamite are rated PG. The rest are PG-13.`],
      [`What is the movie where a dad dresses as a nanny?`, `Mrs. Doubtfire (1993), with Robin Williams as a father who disguises himself as an elderly British nanny to spend time with his children.`],
      [`What comedy can I watch with a teenager?`, `Mean Girls, Legally Blonde, Miss Congeniality and School of Rock are PG-13 comedies that tend to work for teenagers and parents together. Check the content note on each movie page first.`],
      [`Where can I stream these?`, `It varies by country and changes often. Each movie page lists a service only when we have verified it, with the date we checked.`],
    ],
    ['comedies-for-family-movie-night', 'movies-like-home-alone', 'movies-like-elf']),

  g('90s-comedy-movies', '1990s', '90s comedy movies',
    `90s Comedy Movies: The Stars, the Styles and the Films People Still Quote`,
    `A guide to 1990s comedies by the performers who defined the decade, with ratings and a note on what each film is like.`,
    `The 1990s were the decade of the star comedy: films sold on one performer's face and built around what that performer could do. This guide follows the decade through those stars, then through the family films and action comedies that ran alongside them, with a table of ratings near the end.`,
    [
      sec('the-decade', 'What 90s comedy was like', [
        `Three things mark a comedy from this decade. First, it is usually a vehicle: the plot exists to give one person room to perform. Second, it is physical - faces, voices and falls matter more than dialogue. Third, it was made to be watched over and over on video, so it is packed with short, repeatable moments.`,
        `That last point is why these films circulate so well as clips thirty years later. They were designed in scenes. A viewer who has never seen the whole of Dumb and Dumber or Happy Gilmore has very likely seen a minute of each.`,
        `It is also worth saying that some of the humor has aged. Jokes about gender, bodies and disability that passed without comment then can land differently now, and where that applies to a film we say so on its page.`,
      ]),
      sec('jim-carrey', 'Jim Carrey, 1994 to 1997', [
        `No performer owned a stretch of the decade the way Jim Carrey did. In 1994 he released three hits in a single year: Ace Ventura: Pet Detective, The Mask and Dumb and Dumber. Each uses the same elastic face for a different purpose - a swaggering detective, a living cartoon, a gentle fool.`,
        `Liar Liar followed in 1997 and is the most controlled of the four: one rule, a lawyer who cannot lie for a day, and ninety minutes of Carrey fighting his own mouth. If you want one film to show what the fuss was about, start there or with Dumb and Dumber.`,
      ], ['Ace Ventura: Pet Detective', 'The Mask', 'Dumb and Dumber', 'Liar Liar']),
      sec('adam-sandler', 'Adam Sandler', [
        `Adam Sandler's run came in the second half of the decade and has a different flavour: a soft-spoken man-child with a temper. Happy Gilmore puts him on a golf course, The Waterboy on a college football field, and Big Daddy in charge of a five-year-old.`,
        `The three films share a supporting company of friends and running jokes, which is part of their appeal: watching one makes the others funnier.`,
      ], ['Happy Gilmore', 'The Waterboy', 'Big Daddy']),
      sec('family', 'The family blockbusters', [
        `Two of the decade's biggest comedies were made for families by the same director. Home Alone opened the decade with a child's fantasy of having the house to himself. Mrs. Doubtfire, three years later, used a disguise plot to tell a story about divorce.`,
        `Both pair broad physical comedy with real sentiment, and both are still watched every year by people who first saw them as children.`,
      ], ['Home Alone', 'Mrs. Doubtfire']),
      sec('action-and-street', 'Buddies, action and the neighbourhood', [
        `Alongside the star vehicles ran a line of comedies built on pairings. Bad Boys and Rush Hour are action films in which the leads' bickering matters as much as the stunts. Friday is the opposite in scale - one street, one day - and became one of the most quoted films of the decade.`,
        `The Nutty Professor belongs here too: Eddie Murphy returned to the multi-character make-up work he had first tried in the late 1980s and played most of a family at one dinner table.`,
        `What links these four to the star vehicles is the same reliance on voice. Each has at least one performer who can make a plain line funny by the way he says it, and each was quoted in playgrounds and offices for years after release.`,
      ], ['Bad Boys', 'Rush Hour', 'Friday', 'The Nutty Professor']),
      sec('table', 'The films by year', [
        `Thirteen films from the decade, in order of release.`,
      ], [], { head: ['Movie', 'US rating', 'Year', 'In a line'], rows: [
        ['Home Alone', 'PG', '1990', 'A boy defends his house at Christmas'],
        ['Mrs. Doubtfire', 'PG-13', '1993', 'A father becomes his own children\'s nanny'],
        ['Ace Ventura: Pet Detective', 'PG-13', '1994', 'A detective who only takes animal cases'],
        ['The Mask', 'PG-13', '1994', 'A shy clerk turns into a cartoon'],
        ['Dumb and Dumber', 'PG-13', '1994', 'Two fools drive to Aspen'],
        ['Bad Boys', 'R', '1995', 'Two detectives swap lives'],
        ['Friday', 'R', '1995', 'One day on one street'],
        ['Happy Gilmore', 'PG-13', '1996', 'A hockey player joins the golf tour'],
        ['The Nutty Professor', 'PG-13', '1996', 'A professor invents a thinner self'],
        ['Liar Liar', 'PG-13', '1997', 'A lawyer cannot lie for a day'],
        ['The Waterboy', 'PG-13', '1998', 'A water boy becomes a star tackler'],
        ['Rush Hour', 'PG-13', '1998', 'A fighter and a talker share a case'],
        ['Big Daddy', 'PG-13', '1999', 'A slacker looks after a five-year-old'],
      ] }),
    ],
    [
      [`Which Jim Carrey movies came out in 1994?`, `Three: Ace Ventura: Pet Detective, The Mask and Dumb and Dumber.`],
      [`What are the best 90s comedies for families?`, `Home Alone is rated PG; Mrs. Doubtfire and Liar Liar are PG-13 and generally suit older children. See our family comedy guide for more detail.`],
      [`Which 90s comedies in this guide are rated R?`, `Bad Boys and Friday. The other eleven are rated PG or PG-13.`],
      [`What is the 90s movie where a golfer fights a game-show host?`, `Happy Gilmore (1996). Adam Sandler's character is paired with a television host at a celebrity tournament and the two end up brawling on the course.`],
      [`Where can I watch 90s comedies?`, `Availability changes and depends on your country. Each movie page shows a service only when we have verified it.`],
    ],
    ['movies-like-dumb-and-dumber', 'movies-like-happy-gilmore', 'movies-like-friday']),

  g('high-school-comedy-movies', 'high-school', 'high school comedy movies',
    `High School Comedy Movies: Cliques, Outsiders and Adults Who Went Back`,
    `A guide to high-school comedies: satires, outsider stories and films about adults returning to school, with ratings.`,
    `High school is the one setting almost every viewer knows from the inside, which is why comedies set there travel so well. This guide sorts them by point of view - the satirist looking at the whole system, the outsider at the bottom of it, and the adult sent back in - and ends with a table of ratings.`,
    [
      sec('why-school', 'Why the setting works', [
        `A school gives a comedy everything it needs without explanation. There is a closed world, a clear hierarchy, a set of rules that everyone knows and nobody wrote down, and a deadline in the form of graduation or a dance. A film can start in the cafeteria and the audience already understands the stakes.`,
        `The comedies differ in where they stand. Some look down on the whole structure and take it apart. Some stay with one or two people who do not fit. And a third group sends adults back through the doors and asks whether anything has changed.`,
        `Ratings vary widely in this genre, from PG to hard R, and the tone follows. The table at the end sets them side by side.`,
      ]),
      sec('satire', 'The system, taken apart', [
        `Mean Girls is the reference point. A girl who was educated abroad arrives at an American high school, is adopted by its ruling clique, and sets out to destroy it from the inside. The film treats the social order as something to be studied, and gives almost every character a line people still repeat.`,
        `Scary Movie comes at the same world from another angle, replaying the teen horror films of the late 1990s with every decision made more stupid. It is far cruder and has no interest in its characters, but its targets are the same clichés.`,
      ], ['Mean Girls', 'Scary Movie']),
      sec('outsiders', 'The outsiders', [
        `Superbad follows two friends at the bottom of the ladder through one night at the end of their final year. It is extremely crude and, under that, a careful film about two people who are frightened of being separated.`,
        `Napoleon Dynamite takes the same kind of character and removes almost everything else: no party, no deadline until late on, very little plot. Its hero is odd, unembarrassed and treated with affection. The two films are rated at opposite ends of the scale and make a good pair for that reason.`,
      ], ['Superbad', 'Napoleon Dynamite']),
      sec('adults', 'Adults who went back', [
        `21 Jump Street sends two young police officers back to school undercover. The joke is that seven years have changed the rules: the former athlete is now uncool and the former outcast fits in. It is a comedy about how arbitrary the hierarchy always was.`,
        `School of Rock puts an adult in the building as a fraud - a failed musician posing as a substitute teacher - and lets him be good for the children by accident. Central Intelligence begins with a school humiliation and picks up the two people involved twenty years on, with their positions reversed.`,
      ], ['21 Jump Street', 'School of Rock', 'Central Intelligence']),
      sec('after', 'What comes next', [
        `Legally Blonde is set at law school, but it is a high-school film in every way that counts: cliques, a mean prank at a party, and a heroine judged on how she dresses. It is a natural next watch after Mean Girls, and came out three years before it.`,
        `School of Rock and Central Intelligence make a similar point from the adult side: the labels handed out at fifteen stick for a long time, and most of the comedy in this genre comes from people either living up to them or finally shaking them off.`,
      ], ['Legally Blonde']),
      sec('table', 'Side by side', [
        `The same eight films by rating and point of view.`,
      ], [], { head: ['Movie', 'US rating', 'Point of view', 'Tone'], rows: [
        ['Napoleon Dynamite', 'PG', 'An outsider', 'Deadpan and gentle'],
        ['Mean Girls', 'PG-13', 'A newcomer inside the top clique', 'Sharp satire'],
        ['School of Rock', 'PG-13', 'A fake teacher', 'Warm and energetic'],
        ['Legally Blonde', 'PG-13', 'An underestimated student', 'Bright and good-natured'],
        ['Central Intelligence', 'PG-13', 'Former classmates as adults', 'Light action comedy'],
        ['Superbad', 'R', 'Two friends at the bottom', 'Very crude, with heart'],
        ['21 Jump Street', 'R', 'Undercover officers', 'Self-aware and fast'],
        ['Scary Movie', 'R', 'Parody of teen horror', 'Crude spoof'],
      ] }),
    ],
    [
      [`What is the movie where a girl joins the popular clique to take it down?`, `Mean Girls (2004), written by Tina Fey, with Lindsay Lohan and Rachel McAdams.`],
      [`What is the movie with the fake ID that just says McLovin?`, `Superbad (2007). The ID belongs to Fogell, played by Christopher Mintz-Plasse.`],
      [`Which high-school comedies are suitable for younger teens?`, `Napoleon Dynamite is rated PG. Mean Girls, School of Rock and Legally Blonde are PG-13. Superbad, 21 Jump Street and Scary Movie are rated R.`],
      [`What is the movie where cops go undercover as students?`, `21 Jump Street (2012), with Jonah Hill and Channing Tatum.`],
      [`Where can I watch them?`, `It depends on your country and changes often. Each movie page shows a service only when we have verified it, with the date.`],
    ],
    ['movies-like-mean-girls', 'movies-like-superbad', 'movies-like-napoleon-dynamite']),

  g('parody-movies', 'parody', 'parody movies',
    `Parody Movies: Spoofs, Satires and Comedies That Make Fun of Other Films`,
    `A guide to parody and spoof comedies, from scene-by-scene send-ups to satires of whole industries, with ratings.`,
    `"Parody" covers several different things. Some films replay famous scenes with the jokes turned up. Some invent a new story to mock a whole industry. And some are proper genre films that keep pointing at their own clichés. This guide separates the three, because a viewer who loves one kind does not always enjoy the others.`,
    [
      sec('three-kinds', 'Three kinds of parody', [
        `A spoof copies specific films. It takes scenes the audience already knows and plays them wrong, and it works best soon after its targets were released. A satire builds an original story to make fun of a world - fashion, Hollywood, television news - and ages more slowly because the target is a type, not a title.`,
        `The third kind is the self-aware genre film. It delivers the car chases and shoot-outs it is mocking, and stops every so often to point out how silly they are. These are the easiest to enjoy without knowing the sources.`,
        `Knowing which kind you are in the mood for saves time. The sections below take them in order.`,
      ]),
      sec('spoofs', 'Direct spoofs', [
        `Scary Movie is the clearest example in our catalogue. It restages the teen horror hits of the late 1990s almost shot for shot, with a cast of characters who make the worst available choice every time, and adds a parody of an action film for good measure.`,
        `It is crude, fast and tied to its year - some of its references were adverts and catchphrases of the moment. If you have seen the films it copies, it is very funny. If you have not, it still mostly works as a string of sketches.`,
      ], ['Scary Movie']),
      sec('satires', 'Satires of an industry', [
        `Zoolander invents a male supermodel and uses him to make fun of fashion. Tropic Thunder, from the same director and star, turns on Hollywood: a group of actors making a war film who do not notice when the danger becomes real. Anchorman does the same for local television news in the 1970s.`,
        `Dodgeball belongs here too. It follows every beat of an underdog sports film - the misfit team, the training, the tournament - while making sure the audience knows how predictable those beats are.`,
      ], ['Zoolander', 'Tropic Thunder', 'Anchorman: The Legend of Ron Burgundy', 'Dodgeball: A True Underdog Story']),
      sec('self-aware', 'Genre films that know what they are', [
        `The Other Guys opens with two action-film supercops doing everything action heroes do, then turns to the two detectives at the back of the office. It is a real buddy-cop film that keeps deflating the genre, down to an explosion that actually hurts.`,
        `21 Jump Street is a remake that admits it is a remake in its first ten minutes and carries on joking about sequels, explosions and recycled ideas throughout. Both films work as straightforward action comedies if you ignore the commentary.`,
        `This third kind is also the safest choice for a mixed group. Nobody needs to have seen the originals, the action is staged properly, and the jokes about genre rules are a bonus for anyone who notices them.`,
      ], ['The Other Guys', '21 Jump Street']),
      sec('table', 'Which kind is which', [
        `The seven films by type, with what each is aiming at.`,
      ], [], { head: ['Movie', 'US rating', 'Kind', 'Target'], rows: [
        ['Scary Movie', 'R', 'Direct spoof', 'Late-1990s teen horror'],
        ['Zoolander', 'PG-13', 'Satire', 'The fashion industry'],
        ['Anchorman: The Legend of Ron Burgundy', 'PG-13', 'Satire', 'Local television news'],
        ['Dodgeball: A True Underdog Story', 'PG-13', 'Satire', 'Underdog sports films'],
        ['Tropic Thunder', 'R', 'Satire', 'Hollywood and actors'],
        ['The Other Guys', 'PG-13', 'Self-aware genre film', 'Buddy-cop action'],
        ['21 Jump Street', 'R', 'Self-aware genre film', 'Remakes and cop shows'],
      ] }),
      sec('a-note', 'A note on what has aged', [
        `Parody often gets its laughs by going too far, and some of these films contain material that drew criticism at the time or has since. Tropic Thunder is the best-known case: its satire of actors chasing awards uses language and make-up that many viewers find offensive, and disability groups protested when it was released. We note this on the relevant movie pages so that you can make your own choice.`,
      ]),
    ],
    [
      [`What is the difference between a parody and a satire?`, `A parody or spoof imitates specific films or scenes for laughs. A satire uses an original story to make fun of a real-world target such as an industry or a type of person. Many comedies do a bit of both.`],
      [`What is the spoof of Scream and I Know What You Did Last Summer?`, `Scary Movie (2000), directed by Keenen Ivory Wayans.`],
      [`What is the comedy about actors making a war film?`, `Tropic Thunder (2008), directed by and starring Ben Stiller, with Robert Downey Jr. and Jack Black.`],
      [`Which parody movies are not rated R?`, `Of the films in this guide, Zoolander, Anchorman, Dodgeball and The Other Guys are rated PG-13. Scary Movie, Tropic Thunder and 21 Jump Street are rated R.`],
      [`Where can I watch them?`, `Availability changes by country. Each movie page lists a service only when we have verified it.`],
    ],
    ['movies-like-scary-movie', 'movies-like-tropic-thunder', 'movies-like-zoolander']),

  g('black-comedy-movies-90s-2000s', 'black-led-90s-2000s', 'black comedy movies 90s and 2000s',
    `Black Comedy Movies of the 90s and 2000s: The Stars and Films That Defined an Era`,
    `A guide to comedies led by Black stars and filmmakers from the late 1980s to the 2000s, with ratings and what each is like.`,
    `This guide is about comedies led by Black performers and filmmakers from the late 1980s through the 2000s - the meaning most people have in mind when they search for the phrase. If you were looking for dark comedy, the kind built on grim subject matter, our dark-humor page is the place to go. The films here are grouped by the people who made them, with a table of ratings near the end.`,
    [
      sec('the-era', 'Why this stretch matters', [
        `Between the late 1980s and the mid-2000s a group of performers who had come up through stand-up and sketch television became some of the most bankable names in American film. They worked with each other constantly, and the same faces turn up in one another's films in small roles and cameos.`,
        `The comedies they made range from big studio productions with heavy make-up effects to small films shot on a single street. What they share is a style rooted in live performance: fast talk, sharp reactions and characters built from a voice.`,
        `Many of them are also among the most quoted and most shared comedies of any kind from those years, which is why clips from them keep circulating.`,
      ]),
      sec('eddie-murphy', 'Eddie Murphy', [
        `Coming to America, from 1988, sits just before the period but sets it up. Eddie Murphy plays an African prince who moves to Queens to find a wife who loves him for himself, and - under layers of make-up - several of the men in the local barbershop.`,
        `He returned to that trick on a larger scale in The Nutty Professor in 1996, playing a shy scientist, his swaggering alter ego and most of the scientist's family at one dinner table. Both films are romantic at heart, and both depend on a performer who can argue with himself.`,
      ], ['Coming to America', 'The Nutty Professor']),
      sec('friday', 'Friday and the neighbourhood comedy', [
        `Friday, from 1995, was co-written by Ice Cube, who stars as a young man with one day to help a friend out of trouble. Almost nothing happens beyond people stopping by a porch, and that is the point: it is a comedy about a place and the characters in it.`,
        `It launched Chris Tucker, gave early scene-stealing parts to several comedians who became stars, and produced at least one phrase that entered everyday speech.`,
      ], ['Friday']),
      sec('action', 'Action comedies', [
        `Bad Boys, also from 1995, turned two television stars, Martin Lawrence and Will Smith, into film leads by putting them in a glossy action film and letting them argue. Rush Hour did something similar three years later, pairing Chris Tucker with Jackie Chan.`,
        `In both, the plot is standard and the appeal is the talk. Central Intelligence, from 2016, is a later example of the same formula, with Kevin Hart as the fast-talking half of the pair.`,
      ], ['Bad Boys', 'Rush Hour', 'Central Intelligence']),
      sec('wayans', 'The Wayans family', [
        `The Wayans family had been a force in television comedy before moving into film. Scary Movie, directed by Keenen Ivory Wayans and co-written by and starring his brothers Shawn and Marlon, was a huge hit in 2000 and started a long-running series.`,
        `Four years later the same three made White Chicks, in which the brothers play FBI agents disguised as two socialites. It was dismissed by many critics on release and has since become one of the most shared comedies of its decade.`,
        `The family's work also shows how connected this generation was. Performers moved between each other's television shows and films, and a small part in one comedy often led to a bigger one in the next, which is why watching these films in order of release feels like following one large company of actors.`,
      ], ['Scary Movie', 'White Chicks']),
      sec('table', 'The films at a glance', [
        `In order of release.`,
      ], [], { head: ['Movie', 'US rating', 'Year', 'What it is'], rows: [
        ['Coming to America', 'R', '1988', 'Romantic comedy about a prince in Queens'],
        ['Bad Boys', 'R', '1995', 'Buddy-cop action with an identity swap'],
        ['Friday', 'R', '1995', 'One day in a neighbourhood'],
        ['The Nutty Professor', 'PG-13', '1996', 'One actor as a whole family'],
        ['Rush Hour', 'PG-13', '1998', 'Martial arts and fast talk'],
        ['Scary Movie', 'R', '2000', 'Spoof of teen horror films'],
        ['White Chicks', 'PG-13', '2004', 'FBI agents in disguise'],
        ['Central Intelligence', 'PG-13', '2016', 'A later buddy action comedy'],
      ] }),
    ],
    [
      [`Does "black comedy" mean dark comedy?`, `It can. In film criticism, black comedy usually means comedy about grim subjects. In everyday searches it often means comedies with Black stars and filmmakers, which is what this guide covers.`],
      [`What is the movie where Eddie Murphy plays a whole family?`, `The Nutty Professor (1996). He plays Professor Sherman Klump, Buddy Love and several members of the Klump family.`],
      [`What movie is "Bye, Felisha" from?`, `Friday (1995). Ice Cube's character says it to a neighbour who keeps asking to borrow things.`],
      [`What is the movie where two brothers go undercover as women?`, `White Chicks (2004), with Shawn Wayans and Marlon Wayans, directed by Keenen Ivory Wayans.`],
      [`Which of these are not rated R?`, `The Nutty Professor, Rush Hour, White Chicks and Central Intelligence are rated PG-13. Coming to America, Bad Boys, Friday and Scary Movie are rated R.`],
    ],
    ['movies-like-friday', 'movies-like-coming-to-america', 'movies-like-white-chicks']),

  g('comedy-movies-for-date-night', 'date-night', 'comedy movies for date night',
    `Comedy Movies for Date Night: Picks That Work for Two`,
    `A guide to comedies for watching as a couple, grouped by mood, with ratings and a note on how crude each one gets.`,
    `A date-night film has a particular job. It has to be funny to two people who may not laugh at the same things, it should not need full attention for two hours, and it helps if there is a romance somewhere in it. This guide groups comedies by the mood of the evening and tells you how crude each one gets before you press play.`,
    [
      sec('what-works', 'What makes a comedy work for two', [
        `Three things tend to matter. The first is range: a film with only one kind of joke will lose whichever of you does not like that kind. The comedies below mix physical comedy, dialogue and character.`,
        `The second is a love story, even a small one. It gives the film a shape and gives a couple something to react to together. The third is tone. A comedy that is very crude can be exactly right or badly wrong depending on how long you have known each other, so each section says where its films fall.`,
        `Everything here is live action and under two and a quarter hours.`,
      ]),
      sec('easy', 'Easy, good-natured picks', [
        `If you want something nobody will object to, start here. Legally Blonde is bright and quick, and has a heroine it is impossible to dislike. Miss Congeniality has an FBI agent undercover at a beauty pageant, with a romance that grows out of the partnership.`,
        `Meet the Parents is a comedy of embarrassment: a man meeting his girlfriend's father for the first time gets everything wrong. Most people have lived through a mild version of it, which makes it a good one to watch together. All three are rated PG-13.`,
      ], ['Legally Blonde', 'Miss Congeniality', 'Meet the Parents']),
      sec('romance', 'Comedies with a real romance', [
        `Coming to America is a fairy tale turned inside out - a prince pretending to be poor so that he can be loved for himself - and one of the warmest films on this page. The 40-Year-Old Virgin sounds like the opposite and is not: under very explicit talk it is a kind story about a shy man and a woman with a life of her own.`,
        `Wedding Crashers starts with two men gatecrashing weddings and turns into a love story halfway through without slowing down. All three are rated R.`,
      ], ['Coming to America', 'The 40-Year-Old Virgin', 'Wedding Crashers']),
      sec('couples', 'Films about couples', [
        `Game Night is about a married couple whose competitiveness is the best thing about their relationship. A murder-mystery party turns real, and the two solve it the way they play board games. It is fast, has proper action and is one of the few comedies where the central marriage is happy.`,
        `Bridesmaids is about friendship more than romance, but it has a gentle love story running through it and some of the biggest set pieces of its decade. Both are rated R, Bridesmaids for much cruder material.`,
        `A useful rule for this group: films about people who clearly like each other are easier to watch together than films about people being cruel. Both of these pass that test, which is not true of every comedy with a similar rating.`,
      ], ['Game Night', 'Bridesmaids']),
      sec('table', 'Pick by mood', [
        `How crude each film gets, in plain terms.`,
      ], [], { head: ['Movie', 'US rating', 'Mood', 'How crude'], rows: [
        ['Legally Blonde', 'PG-13', 'Light and cheerful', 'Mild'],
        ['Miss Congeniality', 'PG-13', 'Light, with action', 'Mild'],
        ['Meet the Parents', 'PG-13', 'Awkward and escalating', 'Mild to moderate'],
        ['Coming to America', 'R', 'Romantic', 'Moderate; strong language'],
        ['Game Night', 'R', 'Fast and twisty', 'Moderate; some violence'],
        ['Wedding Crashers', 'R', 'Romantic and rowdy', 'Strong'],
        ['The 40-Year-Old Virgin', 'R', 'Sweet underneath', 'Strong; very explicit talk'],
        ['Bridesmaids', 'R', 'Big set pieces', 'Strong; gross-out scenes'],
      ] }),
      sec('avoid', 'What to skip on an early date', [
        `Some very funny comedies are a risk with someone you do not know well. Films built almost entirely on crude humor, or on one group of friends shouting at each other, tend to split a room. If you are unsure, pick from the first section; the movie pages for the others carry a fuller content note. And if a film is not working after twenty minutes, change it - with comedies you usually know by then.`,
      ]),
    ],
    [
      [`What is a good comedy for a first date at home?`, `Legally Blonde, Miss Congeniality and Meet the Parents are all rated PG-13, easy to follow and unlikely to make anyone uncomfortable.`],
      [`What comedy is good for couples?`, `Game Night is about a happily married couple and works well for two. Coming to America and Wedding Crashers both have a proper love story.`],
      [`Which date-night comedies in this guide are rated R?`, `Coming to America, Game Night, Wedding Crashers, The 40-Year-Old Virgin and Bridesmaids. The other three are PG-13.`],
      [`Is The 40-Year-Old Virgin a romantic comedy?`, `Yes, at heart. It is rated R for very explicit dialogue, but its central story is a gentle romance between Steve Carell's and Catherine Keener's characters.`],
      [`Where can I stream these tonight?`, `It varies by country and changes often. Each movie page shows a service only when we have verified it, with the date we checked.`],
    ],
    ['movies-like-wedding-crashers', 'movies-like-game-night', 'movies-like-bridesmaids']),

  g('r-rated-comedy-movies', 'r-rated', 'r rated comedy movies',
    `R-Rated Comedy Movies: A Guide to the Crude, the Clever and the Ones With a Heart`,
    `A guide to R-rated comedies from the 1980s to the 2010s: what earns each one its rating and which kind of viewer it suits.`,
    `An R rating tells you very little about a comedy. One film earns it with a few minutes of bad language and another with two hours of the most explicit jokes its writers could think of. This guide groups R-rated comedies by what they are actually like, and the table near the end says in plain terms what each one contains.`,
    [
      sec('what-r-means', 'What the rating does and does not tell you', [
        `In the United States an R rating means under-17s need an adult with them. For comedies the usual reasons are language, sexual content and drug use, and less often violence. The rating does not distinguish between a film that swears a lot and one built around explicit set pieces.`,
        `That matters when you are choosing for a group. Some people are happy with any amount of bad language and dislike gross-out scenes; for others it is the reverse. So the sections below are organised by tone, and each film is described by what it leans on.`,
        `It is also worth knowing that several of these films exist in longer unrated versions, which add material cut for cinemas. Our notes describe the standard release.`,
      ]),
      sec('heart', 'Crude on top, kind underneath', [
        `The mid-2000s produced a run of comedies that were more explicit than anything in the mainstream before them and also unusually soft-hearted. The 40-Year-Old Virgin is the first: a film with a blunt title about a gentle man whose friends are the ones who need help.`,
        `Superbad applies the same approach to two school friends on one night, and Bridesmaids to a woman watching her best friend drift away. Wedding Crashers, released the same summer as the first of these, has a similar mix. In all four, the R-rated material is the surface and a friendship or romance is the story.`,
      ], ['The 40-Year-Old Virgin', 'Superbad', 'Bridesmaids', 'Wedding Crashers']),
      sec('chaos', 'Ordinary people, escalating chaos', [
        `A second group takes people with ordinary lives and puts them somewhere they should not be. The Hangover has three men reconstructing a night none of them can remember. We're the Millers sends a fake family across a border with a motor home full of contraband.`,
        `Game Night is the tightest of the three, with a group of friends who think a real kidnapping is a party game. These films have plots that matter, and their ratings owe as much to violence and peril as to language.`,
      ], ['The Hangover', "We're the Millers", 'Game Night']),
      sec('absurd', 'Loud, absurd and improvised', [
        `Step Brothers has almost no plot and does not need one: it is two performers seeing how far a childish argument can go. Tropic Thunder is far bigger - a Hollywood satire with war-film effects - and far more willing to offend. 21 Jump Street sits between them, an action comedy that keeps making fun of itself.`,
        `These are the films where taste matters most. All three rely on performers pushing a joke past the point of comfort, and whether that is hilarious or exhausting depends on the viewer. If you like one of them, the other two are a reasonable bet; if you do not, try the first group.`,
      ], ['Step Brothers', 'Tropic Thunder', '21 Jump Street']),
      sec('earlier', 'Earlier R-rated comedies', [
        `The rating meant something slightly different in earlier decades. Coming to America, from 1988, is a romantic comedy that is rated R almost entirely for language. Friday and Bad Boys, both from 1995, earn theirs through language and, in the second case, action violence. Scary Movie, from 2000, is the crudest film on this page by some distance.`,
      ], ['Coming to America', 'Friday', 'Bad Boys', 'Scary Movie']),
      sec('table', 'What each one leans on', [
        `A plain summary of where the rating comes from. See each movie page for a fuller note.`,
      ], [], { head: ['Movie', 'US rating', 'Leans on', 'Underneath'], rows: [
        ['Coming to America', 'R', 'Language', 'A romance'],
        ['Friday', 'R', 'Language, drug humor', 'A hang-out film'],
        ['Bad Boys', 'R', 'Language, action violence', 'A buddy-cop film'],
        ['Scary Movie', 'R', 'Crude sexual and gross-out humor', 'A horror spoof'],
        ['The 40-Year-Old Virgin', 'R', 'Explicit sexual talk', 'A gentle love story'],
        ['Wedding Crashers', 'R', 'Sexual content, language', 'A romance'],
        ['Superbad', 'R', 'Constant crude talk', 'A friendship'],
        ['Step Brothers', 'R', 'Language, crude humor', 'Two men growing up, slightly'],
        ['Tropic Thunder', 'R', 'Language, violence, offensive satire', 'A Hollywood satire'],
        ['The Hangover', 'R', 'Language, nudity, drug use', 'A mystery'],
        ['Bridesmaids', 'R', 'Crude and gross-out humor', 'A friendship'],
        ['21 Jump Street', 'R', 'Language, drug humor, violence', 'A friendship'],
        ["We're the Millers", 'R', 'Crude sexual humor, language', 'A makeshift family'],
        ['Game Night', 'R', 'Language, violence', 'A marriage'],
      ] }),
    ],
    [
      [`What does an R rating mean for a comedy?`, `In the US, viewers under 17 need an accompanying adult. For comedies the rating usually reflects strong language, sexual content or drug use; it does not tell you which, so two R-rated comedies can be very different.`],
      [`Which R-rated comedies have a love story?`, `The 40-Year-Old Virgin, Wedding Crashers and Coming to America are romances at heart. Game Night is about a married couple.`],
      [`What is the R-rated comedy about a lost night in Las Vegas?`, `The Hangover (2009), with Bradley Cooper, Ed Helms and Zach Galifianakis.`],
      [`Are there unrated versions of these films?`, `Several were released on home video in longer unrated cuts. Streaming services do not always say which version they carry, so check the running time if it matters to you.`],
      [`Where can I watch them?`, `Availability differs by country and changes often. Each movie page shows a service only when we have verified it.`],
    ],
    ['movies-like-the-hangover', 'movies-like-step-brothers', 'movies-like-the-40-year-old-virgin']),
];
