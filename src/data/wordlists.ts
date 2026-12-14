/** Default word lists. Users can edit all of them in the settings. */

export const RU_IGNORE =
  "и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее её мне было вот от меня еще ещё нет о из ему теперь когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой совсем ним здесь этом один почти мой тем чтобы нее неё сейчас были куда зачем всех никогда можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая много разве три эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между это эта который которая которое которые";

export const EN_IGNORE =
  "the a an and or but if of at by for with about against between into through during before after above below to from up down in out on off over under again further then once here there when where why how all any both each few more most other some such no nor not only own same so than too very can will just don should now is are was were be been being have has had having do does did doing i you he she it we they me him her us them my your his its our their this that these those what which who whom whose would could said";

export const RU_STOP =
  "как бы, типа, собственно, вообще, просто, очень, довольно, почти, буквально, практически, наверное, в общем, в общем-то, то есть, это самое, короче, значит, ну, вот, так сказать, как раз, в принципе, на самом деле, по сути, в целом, кстати, впрочем, своего рода, как будто, в какой-то степени";

export const EN_STOP =
  "very, really, just, quite, rather, somewhat, somehow, actually, basically, literally, certainly, definitely, probably, perhaps, maybe, suddenly, seemed to, started to, began to, kind of, sort of, a bit, a little, in order to, you know";

export const DEFAULT_IGNORE = `${RU_IGNORE} ${EN_IGNORE}`.split(" ").join(", ");
export const DEFAULT_STOP = `${RU_STOP}, ${EN_STOP}`;
