import React, { useState } from 'react';
import { useDispatch } from 'react-redux';
import {
  Box,
  Button,
  Chip,
  List,
  ListItem,
  ListItemText,
  Paper,
  TextField,
  Typography
} from '@mui/material';
import { addTeamMember, removeTeamMember } from '../../redux/slices/projectSlice';
import { getMembers } from '../../utils/projects';

/**
 * ProjectTeam component
 * Shows who works on a project, and lets the owner change that
 */
const ProjectTeam = ({ project, canEdit }) => {
  const dispatch = useDispatch();
  const [email, setEmail] = useState('');

  const handleAdd = async event => {
    event.preventDefault();
    const result = await dispatch(addTeamMember({ id: project._id, email: email.trim() }));
    if (addTeamMember.fulfilled.match(result)) setEmail('');
  };

  const handleRemove = ({ _id, username }) => {
    if (window.confirm(`Remove ${username} from this project? Findings assigned to ${username} will be assigned to nobody.`)) {
      dispatch(removeTeamMember({ projectId: project._id, userId: _id }));
    }
  };

  return (
    <Paper component="section" elevation={2} sx={{ p: 3 }}>
      <Typography variant="h6" component="h2">Team</Typography>
      <Typography variant="body2" color="textSecondary">
        Members see the project, change the status of findings, and can have findings assigned to them.
      </Typography>
      <List>
        {getMembers(project).map(member => (
          <ListItem
            key={member._id}
            disableGutters
            divider
            secondaryAction={member._id === project.owner?._id
              ? <Chip label="Owner" size="small" />
              : canEdit && (
                <Button color="error" size="small" aria-label={`Remove ${member.username}`} onClick={() => handleRemove(member)}>
                  Remove
                </Button>
              )}
          >
            <ListItemText primary={member.username} secondary={member.email} sx={{ overflowWrap: 'anywhere', pr: 6 }} />
          </ListItem>
        ))}
      </List>
      {canEdit && (
        <Box component="form" onSubmit={handleAdd} sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start', mt: 1 }}>
          <TextField
            label="Email"
            type="email"
            size="small"
            required
            value={email}
            onChange={event => setEmail(event.target.value)}
            helperText="They need an account on this dashboard first."
            sx={{ minWidth: 280 }}
          />
          <Button type="submit" variant="contained">Add member</Button>
        </Box>
      )}
    </Paper>
  );
};

export default ProjectTeam;
