import { shouldAnalyze, TopicScorer, type TopicModel } from "../../../shared/topics";
import topicModel from "../../../shared/topics-model.json";

let scorer: TopicScorer | null = null;

/**
 * Whether a video reads as economics or politics from its title and description: the classifier and rule the
 * extension uses before analysing a video (shared/topics.ts). Only such videos are listed under "Recently analysed".
 * Built on first use; scoring a title takes well under a millisecond.
 */
export function isTopical(title: string, description = ""): boolean {
  scorer ??= new TopicScorer(topicModel as TopicModel);
  return shouldAnalyze(scorer.classify(title, description));
}
