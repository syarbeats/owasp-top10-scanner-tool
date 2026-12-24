/** Get the people who can work on a project, with the owner first */
export const getMembers = project =>
  // An account that was deleted has no name
  project ? [project.owner, ...project.team].filter(member => member?.username) : [];

export const isOwner = (project, user) => Boolean(user) && project.owner?._id === user.id;
