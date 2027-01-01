import { ChatIcon } from "../ui/ChatIcon";
import { IconButton } from "../ui/IconButton";

/** The way to the letters with somebody, in their row. `label`: with their name in it. */
export function WriteSign({ label, onPress }: { readonly label: string; readonly onPress: () => void }) {
  return (
    <IconButton className="writeSign" label={label} title={label} onClick={onPress}>
      <ChatIcon />
    </IconButton>
  );
}
