/**
 * PPTX writer.
 *
 * A .pptx is a ZIP of a dozen XML parts. Writing those parts is ~2 kB of code and
 * removes a 2 MB library, so the deck tool ships without a dependency. The output
 * is a valid minimal presentation: title slide plus one slide per section, with
 * bullets, in the default Office theme.
 */

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const groupShape = (id: number, name: string, title: string, bullets: string[], titleOnly = false) => {
  const body = bullets.map((b) => `<a:p><a:r><a:rPr lang="fa-IR" sz="1800"/><a:t>${esc(b).slice(0, 500)}</a:t></a:r></a:p>`).join("");
  return `<p:sp>
  <p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="685800" y="685800"/><a:ext cx="9144000" cy="1600200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
  <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="fa-IR" sz="3600" b="1"/><a:t>${esc(title).slice(0, 200)}</a:t></a:r></a:p></p:txBody>
</p:sp>${titleOnly ? "" : `
<p:sp>
  <p:nvSpPr><p:cNvPr id="${id + 1}" name="Body ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="685800" y="2560320"/><a:ext cx="9144000" cy="3429000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
  <p:txBody><a:bodyPr/><a:lstStyle/>${body || "<a:p/>"}</p:txBody>
</p:sp>`}`;
};

const slideXml = (title: string, bullets: string[], titleOnly = false) =>
  `${XML}<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
${groupShape(2, "Title " + title.slice(0, 20), title, bullets, titleOnly)}
</p:spTree></p:cSld></p:sld>`;

/** Returns every member of the presentation package, ready to be zipped. */
export function buildPptx(title: string, slides: { title?: string; bullets?: string[] }[]): { path: string; text: string }[] {
  const all = [{ title, bullets: [] as string[] }, ...slides.map((s) => ({ title: s.title ?? "Slide", bullets: (s.bullets ?? []).map(String) }))];
  const files: { path: string; text: string }[] = [];
  files.push({
    path: "[Content_Types].xml",
    text: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
${all.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("\n")}
</Types>`,
  });
  files.push({
    path: "_rels/.rels",
    text: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`,
  });
  files.push({
    path: "ppt/presentation.xml",
    text: `${XML}<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
<p:sldIdLst>${all.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("")}</p:sldIdLst>
<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`,
  });
  files.push({
    path: "ppt/_rels/presentation.xml.rels",
    text: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${all.map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join("\n")}
</Relationships>`,
  });
  all.forEach((s, i) => files.push({ path: `ppt/slides/slide${i + 1}.xml`, text: slideXml(s.title, s.bullets, i === 0) }));
  return files;
}
