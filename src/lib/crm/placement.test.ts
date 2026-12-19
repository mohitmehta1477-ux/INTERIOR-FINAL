import { describe, expect, it } from "vitest";

import {
  canPlace,
  downlineOf,
  eligibleManagers,
  visibleTreePeople,
  type Viewer,
} from "./placement";
import type { Employee } from "./types";

const DESIGN = "dept-design";
const CONSTRUCTION = "dept-construction";

const emp = (
  id: string,
  department_id: string | null,
  manager_id: string | null = null,
  is_active = true,
): Employee => ({
  id,
  full_name: id,
  employee_code: id,
  company: null,
  designation: null,
  designation_id: null,
  phone: null,
  email: null,
  department_id,
  manager_id,
  manager_locked: false,
  is_active,
  joined_on: "2026-01-01",
  roles: [],
});

const people: Employee[] = [
  emp("designer-head", DESIGN),
  emp("designer", DESIGN, "designer-head"),
  emp("draftsman", DESIGN, "designer"),
  emp("construction-head", CONSTRUCTION),
  emp("spm", CONSTRUCTION, "construction-head"),
  emp("pm", CONSTRUCTION, "spm"),
  emp("inactive-designer", DESIGN, "designer-head", false),
];

const byId = (id: string) => people.find((p) => p.id === id)!;

const designerHead: Viewer = {
  id: "designer-head",
  isAdmin: false,
  canManage: true,
  departmentId: DESIGN,
};
const constructionHead: Viewer = {
  id: "construction-head",
  isAdmin: false,
  canManage: true,
  departmentId: CONSTRUCTION,
};
const superAdmin: Viewer = {
  id: "admin",
  isAdmin: true,
  canManage: true,
  departmentId: null,
};
const member: Viewer = {
  id: "designer",
  isAdmin: false,
  canManage: false,
  departmentId: DESIGN,
};

describe("canPlace", () => {
  it("lets a Designer Head place only Design team members", () => {
    expect(canPlace(designerHead, byId("designer"))).toBe(true);
    expect(canPlace(designerHead, byId("draftsman"))).toBe(true);
    expect(canPlace(designerHead, byId("spm"))).toBe(false);
    expect(canPlace(designerHead, byId("construction-head"))).toBe(false);
  });

  it("lets a Construction Head place only Construction team members", () => {
    expect(canPlace(constructionHead, byId("spm"))).toBe(true);
    expect(canPlace(constructionHead, byId("pm"))).toBe(true);
    expect(canPlace(constructionHead, byId("designer"))).toBe(false);
    expect(canPlace(constructionHead, byId("draftsman"))).toBe(false);
  });

  it("never lets a head place himself", () => {
    expect(canPlace(designerHead, byId("designer-head"))).toBe(false);
    expect(canPlace(constructionHead, byId("construction-head"))).toBe(false);
  });

  it("lets a super admin place anyone but himself", () => {
    expect(canPlace(superAdmin, byId("designer"))).toBe(true);
    expect(canPlace(superAdmin, byId("pm"))).toBe(true);
    expect(canPlace({ ...superAdmin, id: "designer" }, byId("designer"))).toBe(false);
  });

  it("blocks plain members entirely", () => {
    expect(canPlace(member, byId("draftsman"))).toBe(false);
  });

  it("blocks a head with no team assigned", () => {
    expect(canPlace({ ...designerHead, departmentId: null }, byId("designer"))).toBe(
      false,
    );
  });
});

describe("eligibleManagers", () => {
  it("keeps Design placements inside the Design team", () => {
    const ids = eligibleManagers(designerHead, people, byId("draftsman")).map(
      (e) => e.id,
    );
    expect(ids).toContain("designer-head");
    expect(ids).toContain("designer");
    expect(ids).not.toContain("construction-head");
    expect(ids).not.toContain("spm");
  });

  it("keeps Construction placements inside the Construction team", () => {
    const ids = eligibleManagers(constructionHead, people, byId("pm")).map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(["construction-head", "spm"]));
    expect(ids).not.toContain("designer");
  });

  it("excludes self, inactive people and the person's own downline", () => {
    const ids = eligibleManagers(designerHead, people, byId("designer")).map(
      (e) => e.id,
    );
    expect(ids).not.toContain("designer");
    expect(ids).not.toContain("draftsman");
    expect(ids).not.toContain("inactive-designer");
  });

  it("lets a super admin pick across teams", () => {
    const ids = eligibleManagers(superAdmin, people, byId("draftsman")).map((e) => e.id);
    expect(ids).toContain("construction-head");
  });
});

describe("downlineOf", () => {
  it("walks the whole chain", () => {
    expect([...downlineOf(people, "construction-head")].toSorted()).toEqual(["pm", "spm"]);
  });
});

describe("visibleTreePeople", () => {
  it("shows a head only his own team", () => {
    expect(visibleTreePeople(designerHead, people).every((e) => e.department_id === DESIGN)).toBe(
      true,
    );
    expect(
      visibleTreePeople(constructionHead, people).map((e) => e.id).toSorted(),
    ).toEqual(["construction-head", "pm", "spm"]);
  });

  it("shows a super admin everyone", () => {
    expect(visibleTreePeople(superAdmin, people)).toHaveLength(people.length);
  });
});
