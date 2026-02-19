import { Button, Group } from "./plasma";

export type ContentViewMode = "formatted" | "raw";

type ContentViewToggleProps = {
  mode: ContentViewMode;
  onChange: (mode: ContentViewMode) => void;
};

const VIEW_MODE_OPTIONS: Array<{ label: string; value: ContentViewMode }> = [
  { label: "Formatted", value: "formatted" },
  { label: "Raw text", value: "raw" }
];

export function ContentViewToggle({ mode, onChange }: ContentViewToggleProps) {
  return (
    <Group gap={6} wrap="nowrap">
      {VIEW_MODE_OPTIONS.map((option) => (
        <Button
          key={option.value}
          size="xs"
          color="teal"
          variant={mode === option.value ? "filled" : "light"}
          onClick={() => onChange(option.value)}
          aria-pressed={mode === option.value}
        >
          {option.label}
        </Button>
      ))}
    </Group>
  );
}
