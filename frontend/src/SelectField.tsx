import { useId } from "react";
import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

type Props = {
  label: string;
  value: string;
  placeholder?: string;
  options: [string, string][];
  onChange: (value: string) => void;
};

export default function SelectField({
  label,
  value,
  placeholder,
  options,
  onChange,
}: Props) {
  const id = useId();
  return (
    <div className="select-field">
      <label id={id} htmlFor={id + "-trigger"}>
        {label}
      </label>
      <Select.Root value={value} onValueChange={onChange}>
        <Select.Trigger
          id={id + "-trigger"}
          aria-labelledby={id}
          className="select-trigger"
        >
          <Select.Value placeholder={placeholder} />
          <Select.Icon asChild>
            <ChevronDown />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            className="select-menu"
            position="popper"
            sideOffset={5}
            collisionPadding={10}
          >
            <Select.Viewport>
              {options.map(([key, text]) => (
                <Select.Item key={key} value={key} className="select-option">
                  <Select.ItemText>{text}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
