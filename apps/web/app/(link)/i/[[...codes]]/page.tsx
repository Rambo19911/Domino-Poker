import { linkRoute } from "../../linkRoute";

/** `/i/<own code>`: the game, from a friend. */
const { generateMetadata, Page } = linkRoute("i");

export { generateMetadata };
export default Page;
