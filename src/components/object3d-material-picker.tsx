import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OBJECT3D_MATERIALS } from "@/lib/object3d-material";

export function Object3dMaterialPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <div className="flex min-w-0 flex-wrap gap-2">
    <Select value={OBJECT3D_MATERIALS.some(m => m === value) ? value : "custom"} onValueChange={material => onChange(material === "custom" ? "Material baru" : material)}>
      <SelectTrigger className="h-8 w-36" aria-label="Material 3D Object"><SelectValue /></SelectTrigger>
      <SelectContent>{OBJECT3D_MATERIALS.map(material => <SelectItem key={material} value={material}>{material.charAt(0).toUpperCase() + material.slice(1)}</SelectItem>)}<SelectItem value="custom">Material lainnya</SelectItem></SelectContent>
    </Select>
    <Input className="h-8 w-36" aria-label="Nama material 3D Object" value={value} onChange={event => onChange(event.target.value)} />
  </div>;
}