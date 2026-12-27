// The spot of a route that is touched on its profile. The map listens by itself, so that a finger that moves along the
// profile doesn't draw the whole page again. `follow`: the map moves there if the spot isn't in view.
import { lasting } from "./lists";

export const pointed = lasting<{ at: [number, number]; follow: boolean } | undefined>(undefined);
