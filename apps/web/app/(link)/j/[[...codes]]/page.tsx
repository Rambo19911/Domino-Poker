import { linkRoute } from "../../linkRoute";

/** `/j/<room code>` and `/j/<room code>/<own code>`: a seat at somebody's table. */
const { generateMetadata, Page } = linkRoute("j");

export { generateMetadata };
export default Page;
