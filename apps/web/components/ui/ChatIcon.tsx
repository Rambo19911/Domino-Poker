import { ReliefIcon } from "./ReliefIcon";

/**
 * The chat's speech bubble: on the multiplayer lobby's chat button of a phone and on that of a phone's table. Its three
 * dots are each a part of their own, which a table's button sets moving while lines wait unread.
 */
export function ChatIcon() {
  return (
    <ReliefIcon name="chat">
      <i className="chatIconDot" />
      <i className="chatIconDot" />
      <i className="chatIconDot" />
    </ReliefIcon>
  );
}
