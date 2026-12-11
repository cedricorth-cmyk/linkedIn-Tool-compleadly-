/**
 * Geschlecht aus dem Vornamen, nur wenn eindeutig. Sonst null (nicht raten).
 * Liste deckt die häufigsten Vornamen im deutschsprachigen Raum ab und lässt sich erweitern.
 */
const MALE = `aaron achim adam adrian ahmed albert alexander alfred ali alois andreas andré andre anton armin arne arnd arnold arthur axel bastian ben benedikt benjamin bernd bernhard bert björn bjoern boris bruno burkhard carl carsten christian christoph christopher claus clemens constantin cornelius daniel david denis dennis detlef dieter dietmar dirk dominik edgar eduard egon elias emil enrico erik eric erich ernst erwin eugen fabian falk felix ferdinand finn florian frank franz fred frederik friedrich fritz georg gerald gerd gerhard gernot gerrit gert gregor guido gunnar günter guenter günther gustav hagen hans harald hartmut heiko heinrich heinz helge helmut hendrik henning henrik herbert hermann holger horst hubert hugo ingo jakob jan jannik jens jeremias joachim jochen johann johannes jonas jonathan jörg joerg josef joseph julian julius jürgen juergen justus kai karl karsten kevin klaus konrad konstantin kurt lars laurenz leon leonard leopold lorenz lothar louis lucas ludwig lukas lutz malte manfred manuel marc marcel marco marcus mario marius mark markus martin matthias mathias max maximilian michael mike milan moritz nico niklas nikolas nikolaus nils noah norbert olaf oliver oskar otto pascal patrick paul peter philipp rainer ralf ralph reinhard reinhold rené rene richard robert roland rolf roman rudolf rüdiger ruediger samuel sebastian siegfried simon steffen stefan stephan sven thilo thomas thorsten tilo tim timo tobias tom torsten udo ulrich uwe valentin viktor volker walter werner wilhelm willi wolfgang yannick`;

const FEMALE = `adelheid agnes alexandra alice alina amelie angela angelika anja anke anna anne annette antje antonia astrid barbara beate bettina bianca birgit brigitte britta carina carla carmen carolin caroline charlotte christa christiane christina christine claudia cornelia dagmar daniela diana doris dorothea edith elena elisabeth elke ella ellen emilia emily emma erika esther eva evelyn franziska frauke frederike friederike gabi gabriele gerda gisela gudrun hanna hannah heide heidi heike helen helena helga henriette hildegard ilse ina ines inga inge ingrid iris irene isabel isabell isabella jacqueline jana janina jasmin jennifer jessica johanna josephine judith julia juliane jutta karin karina katharina kathrin katja katrin kerstin kirsten klara kristina larissa laura lea lena lina linda lisa luisa luise lydia maike mareike margarete maria marie marina marion marlene martha martina melanie meike michaela miriam monika nadine nadja natalie nathalie nicole nina nora olga patricia paula petra pia ramona regina renate rita romy rosemarie ruth sabine sabrina sandra sara sarah silke silvia simone sofia sonja sophia sophie stefanie stephanie susanne svenja swantje tamara tanja tatjana theresa therese tina ulrike ursula ute vanessa vera verena veronika viktoria wiebke yvonne`;

const m = new Set(MALE.split(/\s+/));
const f = new Set(FEMALE.split(/\s+/));

export function guessGender(firstName: string): "m" | "w" | null {
  // Bei Doppelnamen ("Hans-Peter", "Anna Lena") zählt der erste Teil
  const first = firstName.trim().replace(/^(?:(?:prof|dr|dipl|ing|mag)\.?(?:-ing\.?)?\s+)+/i, "").toLowerCase().split(/[\s-]+/)[0]?.replace(/[^a-zäöüéèß]/g, "");
  if (!first) return null;
  if (m.has(first) && !f.has(first)) return "m";
  if (f.has(first) && !m.has(first)) return "w";
  return null;
}
