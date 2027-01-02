// Extend the existing Integrations card at render time, rather than changing
// the monolithic workspace source or its existing order and result actions.
const anchor='+(i.id==="lab"&&window.EDGE_REAL?.me?.kind==="admin"?\'<button type="button" class="btn small primary" data-labcorp-setup>Labcorp setup</button>\':"")';
const button='+(i.id==="rad"&&window.EDGE_REAL?.me?.kind==="admin"&&orgAdmin()?\'<button type="button" class="btn small primary" data-radiology-setup>Radiology network setup</button>\':"")';
export function radiologyWorkspace(source){
 if(source.includes("data-radiology-setup"))return source;
 if(source.split(anchor).length!==2)throw new Error("Radiology integration card anchor not found or ambiguous");
 return source.replace(anchor,anchor+button);
}
